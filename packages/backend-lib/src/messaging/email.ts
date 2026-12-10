import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { EMAIL_PROVIDER_TYPE_TO_SECRET_NAME } from "isomorphic-lib/src/constants";
import {
  CreateEmailChannelRequest,
  EmailChannelSummary,
  formatUtcDate,
  UpdateEmailChannelRequest,
} from "isomorphic-lib/src/emailWarmupTypes";
import { unwrap } from "isomorphic-lib/src/resultHandling/resultUtils";
import { schemaValidateWithErr } from "isomorphic-lib/src/resultHandling/schemaValidation";
import {
  BadWorkspaceConfigurationType,
  EmailProviderType,
  MessageTemplateRenderError,
  PersistedEmailProvider,
  SubscriptionChange,
  UpsertEmailProviderRequest,
  WorkspaceWideEmailProviders,
} from "isomorphic-lib/src/types";
import { err, ok, Result } from "neverthrow";
import { v4 as uuid } from "uuid";

import { db, upsert } from "../db";
import {
  defaultEmailProvider as dbDefaultEmailProvider,
  emailProvider as dbEmailProvider,
  emailWarmupCounter as dbEmailWarmupCounter,
  secret as dbSecret,
} from "../db/schema";
import logger from "../logger";
import { generateSubscriptionChangeUrl } from "../subscriptionGroups";
import { EmailProvider } from "../types";

const LIST_UNSUBSCRIBE_POST = "List-Unsubscribe=One-Click" as const;
const DAILY_UTC_HOUR = -1;

const SECRET_KEYS = new Set([
  "apiKey",
  "webhookKey",
  "secretAccessKey",
  "password",
]);

const PROVIDER_DISPLAY_LABELS: Record<WorkspaceWideEmailProviders, string> = {
  [EmailProviderType.SendGrid]: "SendGrid",
  [EmailProviderType.PostMark]: "Postmark",
  [EmailProviderType.AmazonSes]: "Amazon SES",
  [EmailProviderType.Resend]: "Resend",
  [EmailProviderType.MailChimp]: "Mailchimp Transactional",
  [EmailProviderType.Smtp]: "SMTP",
  [EmailProviderType.Test]: "Test",
};

function maskSecretValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

function buildConfigPreview(
  configValue: unknown,
): { hasCredentials: boolean; configPreview: Record<string, string> } {
  if (!configValue || typeof configValue !== "object") {
    return { hasCredentials: false, configPreview: {} };
  }
  const rec = configValue as Record<string, unknown>;
  const preview: Record<string, string> = {};
  let hasCredentials = false;

  for (const [key, value] of Object.entries(rec)) {
    if (key === "type") continue;
    if (typeof value !== "string" || value.trim().length === 0) continue;
    hasCredentials = true;
    if (SECRET_KEYS.has(key)) {
      preview[key] = maskSecretValue(value);
    } else {
      preview[key] = value.trim();
    }
  }

  return { hasCredentials, configPreview: preview };
}

function sanitizeIncomingConfig(
  type: WorkspaceWideEmailProviders,
  incoming: Record<string, unknown>,
  existing?: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = existing ? { ...existing } : {};
  merged.type = type;

  for (const [key, value] of Object.entries(incoming)) {
    if (key === "type") continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      // Preserve existing secret when edit form submits empty/blank secret field
      if (SECRET_KEYS.has(key) && trimmed.length === 0 && existing?.[key]) {
        continue;
      }
      if (trimmed.length > 0) {
        merged[key] = trimmed;
      } else {
        delete merged[key];
      }
    }
  }

  return merged;
}

export interface UnsubscribeHeaders {
  "List-Unsubscribe-Post": typeof LIST_UNSUBSCRIBE_POST;
  "List-Unsubscribe": string;
  "List-ID": string;
}

export function constructUnsubscribeHeaders({
  to,
  from,
  userId,
  identifierKey,
  subscriptionGroupSecret,
  subscriptionGroupName,
  workspaceId,
  subscriptionGroupId,
}: {
  to: string;
  from: string;
  userId: string;
  identifierKey: string;
  subscriptionGroupSecret: string;
  subscriptionGroupName: string;
  workspaceId: string;
  subscriptionGroupId: string;
}): Result<UnsubscribeHeaders, MessageTemplateRenderError> {
  const domain = from.split("@")[1];
  if (!domain) {
    return err({
      type: BadWorkspaceConfigurationType.MessageTemplateRenderError,
      field: "from",
      error: `Invalid from address ${from}`,
    });
  }
  const url = generateSubscriptionChangeUrl({
    workspaceId,
    identifier: to,
    identifierKey,
    subscriptionSecret: subscriptionGroupSecret,
    userId,
    changedSubscription: subscriptionGroupId,
    subscriptionChange: SubscriptionChange.Unsubscribe,
  });
  return ok({
    "List-Unsubscribe-Post": LIST_UNSUBSCRIBE_POST,
    "List-Unsubscribe": `<${url}>`,
    "List-ID": `${subscriptionGroupName} <${subscriptionGroupId}.${domain}>`,
  });
}

export async function upsertEmailProvider({
  workspaceId,
  config,
  setDefault,
}: UpsertEmailProviderRequest): Promise<PersistedEmailProvider> {
  const secretName = EMAIL_PROVIDER_TYPE_TO_SECRET_NAME[config.type];
  return db().transaction(async (tx) => {
    const secret = await upsert({
      table: dbSecret,
      tx,
      target: [dbSecret.workspaceId, dbSecret.name],
      values: {
        workspaceId,
        name: secretName,
        configValue: config,
      },
      set: {
        configValue: config,
      },
    }).then(unwrap);

    // Prefer the legacy unnamed row for this provider type before falling back to any row of this type
    const existingUnnamed = await tx.query.emailProvider.findFirst({
      where: and(
        eq(dbEmailProvider.workspaceId, workspaceId),
        eq(dbEmailProvider.type, config.type),
        isNull(dbEmailProvider.name),
      ),
    });

    const existingEmailProvider =
      existingUnnamed ??
      (await tx.query.emailProvider.findFirst({
        where: and(
          eq(dbEmailProvider.workspaceId, workspaceId),
          eq(dbEmailProvider.type, config.type),
        ),
      }));

    let emailProvider: EmailProvider;
    if (existingEmailProvider) {
      emailProvider = existingEmailProvider;
    } else {
      const [newEmailProvider] = await tx
        .insert(dbEmailProvider)
        .values({
          workspaceId,
          type: config.type,
          secretId: secret.id,
        })
        .returning();

      if (!newEmailProvider) {
        throw new Error("Failed to upsert email provider");
      }
      emailProvider = newEmailProvider;
    }

    if (setDefault) {
      await upsert({
        table: dbDefaultEmailProvider,
        tx,
        target: [dbDefaultEmailProvider.workspaceId],
        values: {
          workspaceId,
          emailProviderId: emailProvider.id,
        },
        set: {
          emailProviderId: emailProvider.id,
        },
      }).then(unwrap);
    }
    return {
      workspaceId: emailProvider.workspaceId,
      id: emailProvider.id,
      type: config.type,
      name: emailProvider.name ?? undefined,
    };
  });
}

export async function getOrCreateEmailProviders({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<PersistedEmailProvider[]> {
  const emailProviders: PersistedEmailProvider[] = (
    await db().query.emailProvider.findMany({
      where: eq(dbEmailProvider.workspaceId, workspaceId),
      with: {
        secret: true,
      },
    })
  ).flatMap((ep) => {
    const typeResult = schemaValidateWithErr(
      ep.type,
      WorkspaceWideEmailProviders,
    );
    if (typeResult.isErr()) {
      logger().error(
        {
          workspaceId,
          err: typeResult.error,
        },
        "Unknown email provider type",
      );
      return [];
    }
    const type: WorkspaceWideEmailProviders = typeResult.value;

    return {
      workspaceId: ep.workspaceId,
      id: ep.id,
      type,
      name: ep.name ?? undefined,
    };
  });

  const upsertPromises: Promise<unknown>[] = [];
  for (const typeKey in EmailProviderType) {
    const type = EmailProviderType[typeKey as keyof typeof EmailProviderType];
    // Impossible, but TypeScript doesn't know that.
    if (type === EmailProviderType.Gmail) {
      continue;
    }
    // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-comparison
    const missing = emailProviders.find((ep) => ep.type === type) === undefined;
    if (missing) {
      upsertPromises.push(
        upsertEmailProvider({
          workspaceId,
          config: { type },
        }).then((ep) => {
          if (ep) {
            emailProviders.push(ep);
          }
        }),
      );
    }
  }
  await Promise.all(upsertPromises);
  return emailProviders;
}

export async function listEmailProviderAccounts({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<EmailChannelSummary[]> {
  const todayUtc = formatUtcDate(new Date());

  const [providers, defaultRow, todayCounters] = await Promise.all([
    db().query.emailProvider.findMany({
      where: eq(dbEmailProvider.workspaceId, workspaceId),
      with: {
        secret: true,
        warmupConfig: true,
      },
      orderBy: [asc(dbEmailProvider.createdAt)],
    }),
    db().query.defaultEmailProvider.findFirst({
      where: eq(dbDefaultEmailProvider.workspaceId, workspaceId),
    }),
    db()
      .select({
        emailProviderId: dbEmailWarmupCounter.emailProviderId,
        sentTotal: sql<number>`COALESCE(SUM(${dbEmailWarmupCounter.sentCount}), 0)::int`,
        deferredTotal: sql<number>`COALESCE(SUM(${dbEmailWarmupCounter.deferredCount}), 0)::int`,
      })
      .from(dbEmailWarmupCounter)
      .where(
        and(
          eq(dbEmailWarmupCounter.workspaceId, workspaceId),
          eq(dbEmailWarmupCounter.utcDate, todayUtc),
          eq(dbEmailWarmupCounter.utcHour, DAILY_UTC_HOUR),
        ),
      )
      .groupBy(dbEmailWarmupCounter.emailProviderId),
  ]);

  const counterByProvider = new Map<
    string,
    { sentTotal: number; deferredTotal: number }
  >();
  for (const row of todayCounters) {
    counterByProvider.set(row.emailProviderId, {
      sentTotal: Number(row.sentTotal) || 0,
      deferredTotal: Number(row.deferredTotal) || 0,
    });
  }

  const summaries: EmailChannelSummary[] = [];

  for (const ep of providers) {
    const typeResult = schemaValidateWithErr(
      ep.type,
      WorkspaceWideEmailProviders,
    );
    if (typeResult.isErr()) {
      continue;
    }
    const type = typeResult.value;
    // Skip internal Test provider unless explicitly named by user
    if (type === EmailProviderType.Test && !ep.name) {
      continue;
    }

    const { hasCredentials, configPreview } = buildConfigPreview(
      ep.secret?.configValue,
    );
    const isDefault = defaultRow?.emailProviderId === ep.id;
    const warmupRules = Array.isArray(ep.warmupConfig?.domainRules)
      ? ep.warmupConfig.domainRules.length
      : 0;
    const counts = counterByProvider.get(ep.id) ?? {
      sentTotal: 0,
      deferredTotal: 0,
    };

    const displayName =
      ep.name && ep.name.trim().length > 0
        ? ep.name.trim()
        : `${PROVIDER_DISPLAY_LABELS[type]} (Primary)`;

    summaries.push({
      id: ep.id,
      workspaceId: ep.workspaceId,
      name: displayName,
      type,
      isDefault,
      fromAddress: isDefault ? (defaultRow?.fromAddress ?? undefined) : undefined,
      hasCredentials,
      configPreview,
      warmupEnabled: ep.warmupConfig?.enabled ?? false,
      warmupRulesCount: warmupRules,
      todaySentTotal: counts.sentTotal,
      todayDeferredTotal: counts.deferredTotal,
      createdAt: ep.createdAt.toISOString(),
      updatedAt: ep.updatedAt.toISOString(),
    });
  }

  // Sort: default first, then configured/named accounts, then alphabetically
  summaries.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    if (a.hasCredentials !== b.hasCredentials) return a.hasCredentials ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return summaries;
}

export async function getEmailProviderAccountSummary({
  workspaceId,
  emailProviderId,
}: {
  workspaceId: string;
  emailProviderId: string;
}): Promise<EmailChannelSummary | null> {
  const all = await listEmailProviderAccounts({ workspaceId });
  return all.find((c) => c.id === emailProviderId) ?? null;
}

export async function createEmailProviderAccount({
  workspaceId,
  name,
  type,
  config,
  setDefault,
  fromAddress,
}: CreateEmailChannelRequest): Promise<
  Result<
    EmailChannelSummary,
    { type: "DuplicateName" | "InvalidConfig"; message: string }
  >
> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    return err({
      type: "InvalidConfig",
      message: "Account name is required.",
    });
  }

  const existingSameName = await db().query.emailProvider.findFirst({
    where: and(
      eq(dbEmailProvider.workspaceId, workspaceId),
      eq(dbEmailProvider.name, trimmedName),
    ),
  });
  if (existingSameName) {
    return err({
      type: "DuplicateName",
      message: `An email channel named "${trimmedName}" already exists in this workspace.`,
    });
  }

  const providerId = uuid();
  const baseSecretName = EMAIL_PROVIDER_TYPE_TO_SECRET_NAME[type];
  const secretName = `${baseSecretName}:${providerId}`;
  const sanitizedConfig = sanitizeIncomingConfig(type, config);

  await db().transaction(async (tx) => {
    const [newSecret] = await tx
      .insert(dbSecret)
      .values({
        workspaceId,
        name: secretName,
        configValue: sanitizedConfig,
      })
      .returning();

    if (!newSecret) {
      throw new Error("Failed to create secret for email channel");
    }

    await tx.insert(dbEmailProvider).values({
      id: providerId,
      workspaceId,
      type,
      name: trimmedName,
      secretId: newSecret.id,
    });

    if (setDefault) {
      await upsert({
        table: dbDefaultEmailProvider,
        tx,
        target: [dbDefaultEmailProvider.workspaceId],
        values: {
          workspaceId,
          emailProviderId: providerId,
          fromAddress: fromAddress?.trim() || null,
        },
        set: {
          emailProviderId: providerId,
          ...(fromAddress !== undefined
            ? { fromAddress: fromAddress.trim() || null }
            : {}),
        },
      }).then(unwrap);
    }
  });

  const summary = await getEmailProviderAccountSummary({
    workspaceId,
    emailProviderId: providerId,
  });
  if (!summary) {
    return err({
      type: "InvalidConfig",
      message: "Created email channel could not be reloaded.",
    });
  }
  return ok(summary);
}

export async function updateEmailProviderAccount({
  workspaceId,
  id,
  name,
  config,
  setDefault,
  fromAddress,
}: UpdateEmailChannelRequest & { id: string }): Promise<
  Result<
    EmailChannelSummary,
    { type: "NotFound" | "DuplicateName"; message: string }
  >
> {
  const existing = await db().query.emailProvider.findFirst({
    where: and(
      eq(dbEmailProvider.id, id),
      eq(dbEmailProvider.workspaceId, workspaceId),
    ),
    with: {
      secret: true,
    },
  });

  if (!existing) {
    return err({
      type: "NotFound",
      message: "Email channel not found in this workspace.",
    });
  }

  const typeResult = schemaValidateWithErr(
    existing.type,
    WorkspaceWideEmailProviders,
  );
  if (typeResult.isErr()) {
    return err({
      type: "NotFound",
      message: "Email channel has unsupported provider type.",
    });
  }
  const providerType = typeResult.value;

  const trimmedName = name !== undefined ? name.trim() : undefined;
  if (trimmedName && trimmedName !== existing.name) {
    const conflict = await db().query.emailProvider.findFirst({
      where: and(
        eq(dbEmailProvider.workspaceId, workspaceId),
        eq(dbEmailProvider.name, trimmedName),
      ),
    });
    if (conflict && conflict.id !== id) {
      return err({
        type: "DuplicateName",
        message: `An email channel named "${trimmedName}" already exists in this workspace.`,
      });
    }
  }

  await db().transaction(async (tx) => {
    if (config) {
      const existingConfig =
        existing.secret?.configValue &&
        typeof existing.secret.configValue === "object"
          ? (existing.secret.configValue as Record<string, unknown>)
          : undefined;
      const mergedConfig = sanitizeIncomingConfig(
        providerType,
        config,
        existingConfig,
      );

      if (existing.secretId) {
        await tx
          .update(dbSecret)
          .set({ configValue: mergedConfig })
          .where(
            and(
              eq(dbSecret.id, existing.secretId),
              eq(dbSecret.workspaceId, workspaceId),
            ),
          );
      } else {
        const baseSecretName = EMAIL_PROVIDER_TYPE_TO_SECRET_NAME[providerType];
        const [newSecret] = await tx
          .insert(dbSecret)
          .values({
            workspaceId,
            name: `${baseSecretName}:${id}`,
            configValue: mergedConfig,
          })
          .returning();
        if (newSecret) {
          await tx
            .update(dbEmailProvider)
            .set({ secretId: newSecret.id })
            .where(
              and(
                eq(dbEmailProvider.id, id),
                eq(dbEmailProvider.workspaceId, workspaceId),
              ),
            );
        }
      }
    }

    if (trimmedName !== undefined) {
      await tx
        .update(dbEmailProvider)
        .set({ name: trimmedName })
        .where(
          and(
            eq(dbEmailProvider.id, id),
            eq(dbEmailProvider.workspaceId, workspaceId),
          ),
        );
    }

    if (setDefault) {
      await upsert({
        table: dbDefaultEmailProvider,
        tx,
        target: [dbDefaultEmailProvider.workspaceId],
        values: {
          workspaceId,
          emailProviderId: id,
          fromAddress: fromAddress?.trim() || null,
        },
        set: {
          emailProviderId: id,
          ...(fromAddress !== undefined
            ? { fromAddress: fromAddress.trim() || null }
            : {}),
        },
      }).then(unwrap);
    } else if (fromAddress !== undefined) {
      // Update fromAddress if this channel is currently the workspace default
      await tx
        .update(dbDefaultEmailProvider)
        .set({ fromAddress: fromAddress.trim() || null })
        .where(
          and(
            eq(dbDefaultEmailProvider.workspaceId, workspaceId),
            eq(dbDefaultEmailProvider.emailProviderId, id),
          ),
        );
    }
  });

  const summary = await getEmailProviderAccountSummary({
    workspaceId,
    emailProviderId: id,
  });
  if (!summary) {
    return err({
      type: "NotFound",
      message: "Updated email channel could not be reloaded.",
    });
  }
  return ok(summary);
}

export async function deleteEmailProviderAccount({
  workspaceId,
  id,
}: {
  workspaceId: string;
  id: string;
}): Promise<Result<void, { type: "NotFound"; message: string }>> {
  const existing = await db().query.emailProvider.findFirst({
    where: and(
      eq(dbEmailProvider.id, id),
      eq(dbEmailProvider.workspaceId, workspaceId),
    ),
    with: {
      secret: true,
    },
  });

  if (!existing) {
    return err({
      type: "NotFound",
      message: "Email channel not found in this workspace.",
    });
  }

  await db().transaction(async (tx) => {
    await tx
      .delete(dbEmailProvider)
      .where(
        and(
          eq(dbEmailProvider.id, id),
          eq(dbEmailProvider.workspaceId, workspaceId),
        ),
      );

    // Only delete dedicated per-account secrets (named "<Provider>:<id>"), preserving legacy shared secrets
    if (existing.secret && existing.secret.name.endsWith(`:${id}`)) {
      await tx
        .delete(dbSecret)
        .where(
          and(
            eq(dbSecret.id, existing.secret.id),
            eq(dbSecret.workspaceId, workspaceId),
          ),
        );
    }
  });

  return ok(undefined);
}

export {
  defaultEmailBody,
  defaultEmailDefinition,
} from "isomorphic-lib/src/email";
