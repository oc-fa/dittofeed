import { randomUUID } from "crypto";
import { and, eq } from "drizzle-orm";
import { createVerifier } from "fast-jwt";
import { schemaValidate } from "isomorphic-lib/src/resultHandling/schemaValidation";
import { err, ok, Result } from "neverthrow";
import { validate } from "uuid";

import config from "./config";
import { constantTimeEqual, generateSecureKey } from "./crypto";
import { db } from "./db";
import {
  secret as dbSecret,
  workspace as dbWorkspace,
  writeKey as dbWriteKey,
} from "./db/schema";
import logger from "./logger";
import {
  OpenIdProfile,
  Workspace,
  WorkspaceStatusDbEnum,
  WriteKeyResource,
} from "./types";

let cachedVerifierKey: string | undefined;
let cachedVerifier: ((token: string) => unknown) | null = null;

function getJwtVerifier(): ((token: string) => unknown) | null {
  const { oidcTokenPublicKey } = config();
  if (!oidcTokenPublicKey) {
    return null;
  }
  if (cachedVerifier && cachedVerifierKey === oidcTokenPublicKey) {
    return cachedVerifier;
  }
  cachedVerifierKey = oidcTokenPublicKey;
  cachedVerifier = createVerifier({
    key: oidcTokenPublicKey,
  });
  return cachedVerifier;
}

export function decodeJwtHeader(header: string): OpenIdProfile | null {
  const bearerToken = header.startsWith("Bearer ")
    ? header.slice("Bearer ".length).trim()
    : header.trim();
  if (!bearerToken) {
    return null;
  }
  const verifier = getJwtVerifier();
  if (!verifier) {
    logger().error(
      "OIDC_TOKEN_PUBLIC_KEY is not configured; refusing to accept unverified JWT.",
    );
    return null;
  }
  let verified: unknown;
  try {
    verified = verifier(bearerToken);
  } catch (e) {
    logger().debug({ err: e }, "JWT signature/claims verification failed");
    return null;
  }

  if (!verified) {
    return null;
  }
  const result = schemaValidate(verified, OpenIdProfile);
  if (result.isErr()) {
    return null;
  }
  return result.value;
}

export function canWorkspaceReceiveEvents({
  workspace,
}: {
  workspace: Workspace;
}): boolean {
  return (
    workspace.status === WorkspaceStatusDbEnum.Active &&
    workspace.type !== "Parent"
  );
}

export async function canWorkspaceReceiveEventsById({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<boolean> {
  const workspace = await db().query.workspace.findFirst({
    where: eq(dbWorkspace.id, workspaceId),
  });
  if (!workspace) {
    return false;
  }
  return canWorkspaceReceiveEvents({ workspace });
}

export type ValidateWriteKeyError =
  | "InvalidWriteKey"
  | "WorkspaceInactive"
  | "WorkspaceIneligible";

/**
 *
 * @param writeKey Authorization header of the form "basic <encodedWriteKey>".
 * The write key is encoded in base64, taking the form base64(secretKeyId:secretKeyValue).
 * @returns if the writeKey is valid, returns the workspace id, otherwise returns null
 */
export async function validateWriteKey({
  writeKey,
}: {
  writeKey: string;
}): Promise<Result<string, ValidateWriteKeyError>> {
  // Extract the encodedWriteKey from the header
  const encodedWriteKey = writeKey.split(" ")[1];
  if (!encodedWriteKey) {
    return err("InvalidWriteKey");
  }

  // Decode the writeKey
  const decodedWriteKey = Buffer.from(encodedWriteKey, "base64").toString(
    "utf-8",
  );

  // Split the writeKey into secretKeyId and secretKeyValue
  const [secretKeyId, secretKeyValue] = decodedWriteKey.split(":");

  if (!secretKeyId || !secretKeyValue || !validate(secretKeyId)) {
    return err("InvalidWriteKey");
  }

  const writeKeyRecord = await db().query.writeKey.findFirst({
    where: eq(dbWriteKey.secretId, secretKeyId),
    with: {
      secret: true,
      workspace: true,
    },
  });

  if (!writeKeyRecord?.secret?.value) {
    return err("InvalidWriteKey");
  }
  if (!canWorkspaceReceiveEvents({ workspace: writeKeyRecord.workspace })) {
    return err("WorkspaceIneligible");
  }

  // Constant-time compare the secretKeyValue with the value from the database
  return constantTimeEqual(writeKeyRecord.secret.value, secretKeyValue)
    ? ok(writeKeyRecord.workspaceId)
    : err("InvalidWriteKey");
}

export async function getOrCreateWriteKey({
  writeKeyName,
  workspaceId,
}: {
  workspaceId: string;
  writeKeyName: string;
}): Promise<WriteKeyResource> {
  const writeKeyValue = generateSecureKey(32);
  logger().debug(
    {
      writeKeyName,
      workspaceId,
    },
    "creating write key",
  );
  return db().transaction(async (tx) => {
    const existingSecret = await tx.query.secret.findFirst({
      where: and(
        eq(dbSecret.workspaceId, workspaceId),
        eq(dbSecret.name, writeKeyName),
      ),
      with: {
        writeKeys: true,
      },
    });
    const existingWriteKey = existingSecret?.writeKeys[0];

    if (existingWriteKey && existingSecret.value) {
      return {
        workspaceId: existingSecret.workspaceId,
        writeKeyName: existingSecret.name,
        writeKeyValue: existingSecret.value,
        secretId: existingSecret.id,
      } satisfies WriteKeyResource;
    }

    // Try to find the secret, create if it doesn't exist
    const [secret] = await tx
      .insert(dbSecret)
      .values({
        workspaceId,
        name: writeKeyName,
        value: writeKeyValue,
      })
      .onConflictDoNothing()
      .returning();
    if (!secret) {
      throw new Error("Failed to create secret");
    }

    // Try to find the writeKey, create if it doesn't exist
    await tx
      .insert(dbWriteKey)
      .values({
        id: randomUUID(),
        secretId: secret.id,
        workspaceId,
      })
      .onConflictDoNothing();
    return {
      workspaceId,
      writeKeyName,
      writeKeyValue,
      secretId: secret.id,
    } satisfies WriteKeyResource;
  });
}

export async function getWriteKeys({
  workspaceId,
}: {
  workspaceId: string;
}): Promise<WriteKeyResource[]> {
  const writeKeys = await db().query.writeKey.findMany({
    where: eq(dbWriteKey.workspaceId, workspaceId),
    with: {
      secret: {
        columns: {
          name: true,
          value: true,
          id: true,
        },
      },
    },
  });
  return writeKeys.flatMap((writeKey) => {
    if (!writeKey.secret.value) {
      return [];
    }
    return {
      writeKeyName: writeKey.secret.name,
      writeKeyValue: writeKey.secret.value,
      secretId: writeKey.secret.id,
      workspaceId,
    };
  });
}
