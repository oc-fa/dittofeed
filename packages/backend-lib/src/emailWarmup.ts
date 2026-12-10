import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  addUtcDays,
  buildBucketKey,
  computeActiveWarmupDay,
  computeEffectiveHourlyCap,
  EmailWarmupBucketProgress,
  EmailWarmupConfigResource,
  EmailWarmupDayCount,
  EmailWarmupDomainRule,
  EmailWarmupStatusResponse,
  expandDay1To30Schedule,
  formatUtcDate,
  normalizeDomainList,
  OTHER_DOMAINS_BUCKET_KEY,
  UpsertEmailWarmupConfigRequest,
} from "isomorphic-lib/src/emailWarmupTypes";

import { db } from "./db";
import {
  emailProvider as dbEmailProvider,
  emailWarmupConfig as dbEmailWarmupConfig,
  emailWarmupCounter as dbEmailWarmupCounter,
} from "./db/schema";
import { getEmailProviderAccountSummary } from "./messaging/email";

const DAILY_UTC_HOUR = -1;

export class EmailWarmupDeferredError extends Error {
  public readonly retryAfterSeconds: number;

  public readonly reason: "daily_limit" | "hourly_limit";

  public readonly bucketKey: string;

  public readonly emailProviderId: string;

  constructor({
    message,
    retryAfterSeconds,
    reason,
    bucketKey,
    emailProviderId,
  }: {
    message: string;
    retryAfterSeconds: number;
    reason: "daily_limit" | "hourly_limit";
    bucketKey: string;
    emailProviderId: string;
  }) {
    super(message);
    this.name = "EmailWarmupDeferredError";
    this.retryAfterSeconds = retryAfterSeconds;
    this.reason = reason;
    this.bucketKey = bucketKey;
    this.emailProviderId = emailProviderId;
  }
}

export function extractRecipientDomain(email: string): string | null {
  const trimmed = email.trim().toLowerCase();
  const angleMatch = trimmed.match(/<([^>]+)>/);
  const addr = angleMatch?.[1] ?? trimmed;
  const atIdx = addr.lastIndexOf("@");
  if (atIdx === -1 || atIdx === addr.length - 1) {
    return null;
  }
  return addr.slice(atIdx + 1).trim();
}

function parseDomainRules(raw: unknown): EmailWarmupDomainRule[] {
  if (!Array.isArray(raw)) return [];
  const rules: EmailWarmupDomainRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" && rec.id ? rec.id : "";
    const domains = Array.isArray(rec.domains)
      ? normalizeDomainList(
          rec.domains.filter((d): d is string => typeof d === "string"),
        )
      : [];
    const schedule = typeof rec.schedule === "string" ? rec.schedule : "";
    const startDate =
      typeof rec.startDate === "string" && rec.startDate.trim()
        ? rec.startDate.trim()
        : undefined;
    const maxPerHour =
      typeof rec.maxPerHour === "number" && !Number.isNaN(rec.maxPerHour)
        ? Math.max(0, Math.floor(rec.maxPerHour))
        : 0;
    const dailyCaps =
      rec.dailyCaps && typeof rec.dailyCaps === "object"
        ? (rec.dailyCaps as Record<string, number>)
        : undefined;
    if (id && domains.length > 0) {
      rules.push({
        id,
        domains,
        startDate,
        schedule,
        dailyCaps,
        maxPerHour,
      });
    }
  }
  return rules;
}

export function defaultEmailWarmupConfig({
  workspaceId,
  emailProviderId,
  now = new Date(),
}: {
  workspaceId: string;
  emailProviderId: string;
  now?: Date;
}): EmailWarmupConfigResource {
  return {
    workspaceId,
    emailProviderId,
    enabled: false,
    defaultStartDate: formatUtcDate(now),
    spreadEvenlyAcross24Hours: true,
    defaultDailyLimit: 0,
    defaultHourlyLimit: 0,
    requeueJitterSeconds: 30,
    domainRules: [],
  };
}

export async function getEmailWarmupConfig({
  workspaceId,
  emailProviderId,
}: {
  workspaceId: string;
  emailProviderId: string;
}): Promise<EmailWarmupConfigResource> {
  const row = await db().query.emailWarmupConfig.findFirst({
    where: and(
      eq(dbEmailWarmupConfig.workspaceId, workspaceId),
      eq(dbEmailWarmupConfig.emailProviderId, emailProviderId),
    ),
  });
  if (!row) {
    return defaultEmailWarmupConfig({ workspaceId, emailProviderId });
  }
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    emailProviderId: row.emailProviderId,
    enabled: row.enabled,
    defaultStartDate: row.defaultStartDate,
    spreadEvenlyAcross24Hours: row.spreadEvenlyAcross24Hours,
    defaultDailyLimit: row.defaultDailyLimit,
    defaultHourlyLimit: row.defaultHourlyLimit,
    requeueJitterSeconds: row.requeueJitterSeconds,
    domainRules: parseDomainRules(row.domainRules),
  };
}

export async function upsertEmailWarmupConfig({
  emailProviderId,
  request,
}: {
  emailProviderId: string;
  request: UpsertEmailWarmupConfigRequest;
}): Promise<EmailWarmupConfigResource | null> {
  const provider = await db().query.emailProvider.findFirst({
    where: and(
      eq(dbEmailProvider.id, emailProviderId),
      eq(dbEmailProvider.workspaceId, request.workspaceId),
    ),
  });
  if (!provider) {
    return null;
  }

  const sanitizedRules: EmailWarmupDomainRule[] = request.domainRules
    .map((rule) => ({
      id: rule.id.trim() || `rule-${Math.random().toString(36).slice(2, 10)}`,
      domains: normalizeDomainList(rule.domains),
      startDate: rule.startDate?.trim() || undefined,
      schedule: rule.schedule.trim(),
      dailyCaps: rule.dailyCaps,
      maxPerHour: Math.max(0, Math.floor(rule.maxPerHour ?? 0)),
    }))
    .filter((r) => r.domains.length > 0);

  const [saved] = await db()
    .insert(dbEmailWarmupConfig)
    .values({
      workspaceId: request.workspaceId,
      emailProviderId,
      enabled: request.enabled,
      defaultStartDate: request.defaultStartDate.trim() || formatUtcDate(new Date()),
      spreadEvenlyAcross24Hours: request.spreadEvenlyAcross24Hours,
      defaultDailyLimit: Math.max(0, Math.floor(request.defaultDailyLimit)),
      defaultHourlyLimit: Math.max(0, Math.floor(request.defaultHourlyLimit)),
      requeueJitterSeconds: Math.max(0, Math.floor(request.requeueJitterSeconds)),
      domainRules: sanitizedRules,
    })
    .onConflictDoUpdate({
      target: [dbEmailWarmupConfig.emailProviderId],
      set: {
        enabled: request.enabled,
        defaultStartDate:
          request.defaultStartDate.trim() || formatUtcDate(new Date()),
        spreadEvenlyAcross24Hours: request.spreadEvenlyAcross24Hours,
        defaultDailyLimit: Math.max(0, Math.floor(request.defaultDailyLimit)),
        defaultHourlyLimit: Math.max(0, Math.floor(request.defaultHourlyLimit)),
        requeueJitterSeconds: Math.max(
          0,
          Math.floor(request.requeueJitterSeconds),
        ),
        domainRules: sanitizedRules,
      },
    })
    .returning();

  if (!saved) {
    throw new Error("Failed to save email warmup config");
  }

  return {
    id: saved.id,
    workspaceId: saved.workspaceId,
    emailProviderId: saved.emailProviderId,
    enabled: saved.enabled,
    defaultStartDate: saved.defaultStartDate,
    spreadEvenlyAcross24Hours: saved.spreadEvenlyAcross24Hours,
    defaultDailyLimit: saved.defaultDailyLimit,
    defaultHourlyLimit: saved.defaultHourlyLimit,
    requeueJitterSeconds: saved.requeueJitterSeconds,
    domainRules: parseDomainRules(saved.domainRules),
  };
}

export interface WarmupReservationResult {
  allowed: boolean;
  reserved?: {
    emailProviderId: string;
    workspaceId: string;
    bucketKey: string;
    utcDate: string;
    utcHour: number;
  };
  deferred?: {
    reason: "daily_limit" | "hourly_limit";
    retryAfterSeconds: number;
    bucketKey: string;
    activeDay: number;
    dailyLimit: number;
    hourlyLimit: number;
  };
}

function getResetCountdowns(now: Date): {
  nextHourResetSeconds: number;
  nextDayResetSeconds: number;
} {
  const nextHourMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    now.getUTCHours() + 1,
    0,
    0,
  );
  const nextDayMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  );
  return {
    nextHourResetSeconds: Math.max(1, Math.ceil((nextHourMs - now.getTime()) / 1000)),
    nextDayResetSeconds: Math.max(1, Math.ceil((nextDayMs - now.getTime()) / 1000)),
  };
}

/**
 * Atomically checks and reserves 1 outbound send slot against the emailProvider's
 * Day 1-30 warmup schedule and hourly burst cap.
 */
export async function reserveWarmupSlot({
  workspaceId,
  emailProviderId,
  recipientEmail,
  now = new Date(),
}: {
  workspaceId: string;
  emailProviderId: string;
  recipientEmail: string;
  now?: Date;
}): Promise<WarmupReservationResult> {
  const row = await db().query.emailWarmupConfig.findFirst({
    where: and(
      eq(dbEmailWarmupConfig.workspaceId, workspaceId),
      eq(dbEmailWarmupConfig.emailProviderId, emailProviderId),
    ),
  });

  if (!row || !row.enabled) {
    return { allowed: true };
  }

  const rules = parseDomainRules(row.domainRules);
  const domain = extractRecipientDomain(recipientEmail);
  const matchedRule = domain
    ? rules.find((r) => r.domains.includes(domain))
    : undefined;

  const utcDate = formatUtcDate(now);
  const utcHour = now.getUTCHours();

  let bucketKey = OTHER_DOMAINS_BUCKET_KEY;
  let activeDay = computeActiveWarmupDay(row.defaultStartDate, now);
  let dailyLimit = row.defaultDailyLimit;
  let hourlyLimit = computeEffectiveHourlyCap({
    dailyCap: dailyLimit,
    explicitMaxPerHour: row.defaultHourlyLimit,
    spreadEvenlyAcross24Hours: row.spreadEvenlyAcross24Hours,
  });

  if (matchedRule) {
    bucketKey = buildBucketKey(matchedRule.domains);
    const ruleStartDate = matchedRule.startDate ?? row.defaultStartDate;
    activeDay = computeActiveWarmupDay(ruleStartDate, now);
    const caps30 = expandDay1To30Schedule(
      matchedRule.schedule,
      matchedRule.dailyCaps,
    );
    const dayIdx = activeDay <= 1 ? 0 : Math.min(29, activeDay - 1);
    dailyLimit = caps30[dayIdx] ?? 0;
    hourlyLimit = computeEffectiveHourlyCap({
      dailyCap: dailyLimit,
      explicitMaxPerHour: matchedRule.maxPerHour,
      spreadEvenlyAcross24Hours: row.spreadEvenlyAcross24Hours,
    });
  }

  const { nextHourResetSeconds, nextDayResetSeconds } = getResetCountdowns(now);
  const jitter =
    row.requeueJitterSeconds > 0
      ? Math.floor(Math.random() * (row.requeueJitterSeconds + 1))
      : 0;

  return db().transaction(async (tx) => {
    // Ensure both counter rows exist so SELECT FOR UPDATE locks atomically
    await tx
      .insert(dbEmailWarmupCounter)
      .values([
        {
          workspaceId,
          emailProviderId,
          bucketKey,
          utcDate,
          utcHour: DAILY_UTC_HOUR,
          sentCount: 0,
          deferredCount: 0,
        },
        {
          workspaceId,
          emailProviderId,
          bucketKey,
          utcDate,
          utcHour,
          sentCount: 0,
          deferredCount: 0,
        },
      ])
      .onConflictDoNothing();

    const lockedRows = await tx
      .select()
      .from(dbEmailWarmupCounter)
      .where(
        and(
          eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
          eq(dbEmailWarmupCounter.bucketKey, bucketKey),
          eq(dbEmailWarmupCounter.utcDate, utcDate),
          inArray(dbEmailWarmupCounter.utcHour, [DAILY_UTC_HOUR, utcHour]),
        ),
      )
      .for("update");

    const dailyRow = lockedRows.find((r) => r.utcHour === DAILY_UTC_HOUR);
    const hourlyRow = lockedRows.find((r) => r.utcHour === utcHour);

    const currentDaily = dailyRow?.sentCount ?? 0;
    const currentHourly = hourlyRow?.sentCount ?? 0;

    if (dailyLimit > 0 && currentDaily >= dailyLimit) {
      await tx
        .update(dbEmailWarmupCounter)
        .set({
          deferredCount: sql`${dbEmailWarmupCounter.deferredCount} + 1`,
        })
        .where(
          and(
            eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
            eq(dbEmailWarmupCounter.bucketKey, bucketKey),
            eq(dbEmailWarmupCounter.utcDate, utcDate),
            inArray(dbEmailWarmupCounter.utcHour, [DAILY_UTC_HOUR, utcHour]),
          ),
        );
      return {
        allowed: false,
        deferred: {
          reason: "daily_limit" as const,
          retryAfterSeconds: nextDayResetSeconds + jitter,
          bucketKey,
          activeDay,
          dailyLimit,
          hourlyLimit,
        },
      };
    }

    if (hourlyLimit > 0 && currentHourly >= hourlyLimit) {
      await tx
        .update(dbEmailWarmupCounter)
        .set({
          deferredCount: sql`${dbEmailWarmupCounter.deferredCount} + 1`,
        })
        .where(
          and(
            eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
            eq(dbEmailWarmupCounter.bucketKey, bucketKey),
            eq(dbEmailWarmupCounter.utcDate, utcDate),
            inArray(dbEmailWarmupCounter.utcHour, [DAILY_UTC_HOUR, utcHour]),
          ),
        );
      return {
        allowed: false,
        deferred: {
          reason: "hourly_limit" as const,
          retryAfterSeconds: nextHourResetSeconds + jitter,
          bucketKey,
          activeDay,
          dailyLimit,
          hourlyLimit,
        },
      };
    }

    await tx
      .update(dbEmailWarmupCounter)
      .set({
        sentCount: sql`${dbEmailWarmupCounter.sentCount} + 1`,
      })
      .where(
        and(
          eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
          eq(dbEmailWarmupCounter.bucketKey, bucketKey),
          eq(dbEmailWarmupCounter.utcDate, utcDate),
          inArray(dbEmailWarmupCounter.utcHour, [DAILY_UTC_HOUR, utcHour]),
        ),
      );

    return {
      allowed: true,
      reserved: {
        emailProviderId,
        workspaceId,
        bucketKey,
        utcDate,
        utcHour,
      },
    };
  });
}

export async function releaseWarmupSlot({
  emailProviderId,
  bucketKey,
  utcDate,
  utcHour,
}: {
  emailProviderId: string;
  bucketKey: string;
  utcDate: string;
  utcHour: number;
}): Promise<void> {
  await db()
    .update(dbEmailWarmupCounter)
    .set({
      sentCount: sql`GREATEST(${dbEmailWarmupCounter.sentCount} - 1, 0)`,
    })
    .where(
      and(
        eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
        eq(dbEmailWarmupCounter.bucketKey, bucketKey),
        eq(dbEmailWarmupCounter.utcDate, utcDate),
        inArray(dbEmailWarmupCounter.utcHour, [DAILY_UTC_HOUR, utcHour]),
      ),
    );
}

export async function resetEmailWarmupCounters({
  workspaceId,
  emailProviderId,
}: {
  workspaceId: string;
  emailProviderId: string;
}): Promise<void> {
  await db()
    .delete(dbEmailWarmupCounter)
    .where(
      and(
        eq(dbEmailWarmupCounter.workspaceId, workspaceId),
        eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
      ),
    );
}

export async function getEmailWarmupStatus({
  workspaceId,
  emailProviderId,
  now = new Date(),
}: {
  workspaceId: string;
  emailProviderId: string;
  now?: Date;
}): Promise<EmailWarmupStatusResponse | null> {
  const channel = await getEmailProviderAccountSummary({
    workspaceId,
    emailProviderId,
  });
  if (!channel) {
    return null;
  }

  const config = await getEmailWarmupConfig({ workspaceId, emailProviderId });
  const currentUtcDate = formatUtcDate(now);
  const currentUtcHour = now.getUTCHours();
  const { nextHourResetSeconds, nextDayResetSeconds } = getResetCountdowns(now);

  // Determine earliest startDate across all rules so we fetch all relevant 30-day counters in one query
  const allStartDates = [
    config.defaultStartDate,
    ...config.domainRules
      .map((r) => r.startDate)
      .filter((d): d is string => Boolean(d)),
  ].sort();
  const earliestDate = allStartDates[0] ?? currentUtcDate;
  const latestStartDate = allStartDates[allStartDates.length - 1] ?? currentUtcDate;
  const latestWindowEnd = addUtcDays(latestStartDate, 30);
  const maxDate =
    currentUtcDate > latestWindowEnd ? currentUtcDate : latestWindowEnd;

  const counters = await db()
    .select()
    .from(dbEmailWarmupCounter)
    .where(
      and(
        eq(dbEmailWarmupCounter.workspaceId, workspaceId),
        eq(dbEmailWarmupCounter.emailProviderId, emailProviderId),
        gte(dbEmailWarmupCounter.utcDate, earliestDate),
        lte(dbEmailWarmupCounter.utcDate, maxDate),
      ),
    );

  // Index counters by `${bucketKey}|${utcDate}|${utcHour}`
  const counterMap = new Map<string, { sent: number; deferred: number }>();
  for (const c of counters) {
    counterMap.set(`${c.bucketKey}|${c.utcDate}|${c.utcHour}`, {
      sent: c.sentCount,
      deferred: c.deferredCount,
    });
  }

  const buckets: EmailWarmupBucketProgress[] = [];

  for (const rule of config.domainRules) {
    const bucketKey = buildBucketKey(rule.domains);
    const startDate = rule.startDate ?? config.defaultStartDate;
    const activeDay = computeActiveWarmupDay(startDate, now);
    const caps30 = expandDay1To30Schedule(rule.schedule, rule.dailyCaps);

    const todayIdx = activeDay <= 1 ? 0 : Math.min(29, activeDay - 1);
    const todayLimit = caps30[todayIdx] ?? 0;
    const hourLimit = computeEffectiveHourlyCap({
      dailyCap: todayLimit,
      explicitMaxPerHour: rule.maxPerHour,
      spreadEvenlyAcross24Hours: config.spreadEvenlyAcross24Hours,
    });

    const todayCounter = counterMap.get(
      `${bucketKey}|${currentUtcDate}|${DAILY_UTC_HOUR}`,
    ) ?? { sent: 0, deferred: 0 };
    const hourCounter = counterMap.get(
      `${bucketKey}|${currentUtcDate}|${currentUtcHour}`,
    ) ?? { sent: 0, deferred: 0 };

    const days1To30: EmailWarmupDayCount[] = caps30.map((cap, idx) => {
      const dayNum = idx + 1;
      const utcDate = addUtcDays(startDate, idx);
      const dayCounter = counterMap.get(
        `${bucketKey}|${utcDate}|${DAILY_UTC_HOUR}`,
      ) ?? { sent: 0, deferred: 0 };
      let status: "past" | "today" | "future" = "future";
      if (utcDate < currentUtcDate) status = "past";
      else if (utcDate === currentUtcDate) status = "today";

      return {
        day: dayNum,
        utcDate,
        limit: cap,
        sent: dayCounter.sent,
        deferred: dayCounter.deferred,
        percent:
          cap > 0 ? Math.min(100, Math.round((dayCounter.sent / cap) * 100)) : 0,
        status,
      };
    });

    buckets.push({
      ruleId: rule.id,
      bucketKey,
      domains: rule.domains,
      startDate,
      activeDay,
      todaySent: todayCounter.sent,
      todayDeferred: todayCounter.deferred,
      todayLimit,
      todayPercent:
        todayLimit > 0
          ? Math.min(100, Math.round((todayCounter.sent / todayLimit) * 100))
          : 0,
      hourSent: hourCounter.sent,
      hourDeferred: hourCounter.deferred,
      hourLimit,
      hourPercent:
        hourLimit > 0
          ? Math.min(100, Math.round((hourCounter.sent / hourLimit) * 100))
          : 0,
      days1To30,
    });
  }

  // Include "Other domains" bucket if default limits are configured or traffic was tracked
  const otherToday = counterMap.get(
    `${OTHER_DOMAINS_BUCKET_KEY}|${currentUtcDate}|${DAILY_UTC_HOUR}`,
  );
  if (
    config.defaultDailyLimit > 0 ||
    config.defaultHourlyLimit > 0 ||
    (otherToday && (otherToday.sent > 0 || otherToday.deferred > 0))
  ) {
    const startDate = config.defaultStartDate;
    const activeDay = computeActiveWarmupDay(startDate, now);
    const todayLimit = config.defaultDailyLimit;
    const hourLimit = computeEffectiveHourlyCap({
      dailyCap: todayLimit,
      explicitMaxPerHour: config.defaultHourlyLimit,
      spreadEvenlyAcross24Hours: config.spreadEvenlyAcross24Hours,
    });
    const todayCounter = otherToday ?? { sent: 0, deferred: 0 };
    const hourCounter = counterMap.get(
      `${OTHER_DOMAINS_BUCKET_KEY}|${currentUtcDate}|${currentUtcHour}`,
    ) ?? { sent: 0, deferred: 0 };

    const days1To30: EmailWarmupDayCount[] = Array.from(
      { length: 30 },
      (_, idx) => {
        const dayNum = idx + 1;
        const utcDate = addUtcDays(startDate, idx);
        const dayCounter = counterMap.get(
          `${OTHER_DOMAINS_BUCKET_KEY}|${utcDate}|${DAILY_UTC_HOUR}`,
        ) ?? { sent: 0, deferred: 0 };
        let status: "past" | "today" | "future" = "future";
        if (utcDate < currentUtcDate) status = "past";
        else if (utcDate === currentUtcDate) status = "today";

        return {
          day: dayNum,
          utcDate,
          limit: todayLimit,
          sent: dayCounter.sent,
          deferred: dayCounter.deferred,
          percent:
            todayLimit > 0
              ? Math.min(100, Math.round((dayCounter.sent / todayLimit) * 100))
              : 0,
          status,
        };
      },
    );

    buckets.push({
      ruleId: OTHER_DOMAINS_BUCKET_KEY,
      bucketKey: OTHER_DOMAINS_BUCKET_KEY,
      domains: ["Other domains"],
      startDate,
      activeDay,
      todaySent: todayCounter.sent,
      todayDeferred: todayCounter.deferred,
      todayLimit,
      todayPercent:
        todayLimit > 0
          ? Math.min(100, Math.round((todayCounter.sent / todayLimit) * 100))
          : 0,
      hourSent: hourCounter.sent,
      hourDeferred: hourCounter.deferred,
      hourLimit,
      hourPercent:
        hourLimit > 0
          ? Math.min(100, Math.round((hourCounter.sent / hourLimit) * 100))
          : 0,
      days1To30,
    });
  }

  return {
    channel,
    config,
    currentUtcDate,
    currentUtcHour,
    nextHourResetSeconds,
    nextDayResetSeconds,
    buckets,
  };
}
