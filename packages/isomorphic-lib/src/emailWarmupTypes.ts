import { Static, Type } from "@sinclair/typebox";

import { WorkspaceWideEmailProviders } from "./types";

export const OTHER_DOMAINS_BUCKET_KEY = "__other__";

export const EmailWarmupDomainRule = Type.Object({
  id: Type.String(),
  domains: Type.Array(Type.String()),
  startDate: Type.Optional(Type.String()),
  schedule: Type.String(),
  dailyCaps: Type.Optional(Type.Record(Type.String(), Type.Number())),
  maxPerHour: Type.Optional(Type.Number()),
});

export type EmailWarmupDomainRule = Static<typeof EmailWarmupDomainRule>;

export const EmailWarmupConfigResource = Type.Object({
  id: Type.Optional(Type.String()),
  workspaceId: Type.String(),
  emailProviderId: Type.String(),
  enabled: Type.Boolean(),
  defaultStartDate: Type.String(),
  spreadEvenlyAcross24Hours: Type.Boolean(),
  defaultDailyLimit: Type.Number(),
  defaultHourlyLimit: Type.Number(),
  requeueJitterSeconds: Type.Number(),
  domainRules: Type.Array(EmailWarmupDomainRule),
});

export type EmailWarmupConfigResource = Static<
  typeof EmailWarmupConfigResource
>;

export const UpsertEmailWarmupConfigRequest = Type.Object({
  workspaceId: Type.String(),
  enabled: Type.Boolean(),
  defaultStartDate: Type.String(),
  spreadEvenlyAcross24Hours: Type.Boolean(),
  defaultDailyLimit: Type.Number(),
  defaultHourlyLimit: Type.Number(),
  requeueJitterSeconds: Type.Number(),
  domainRules: Type.Array(EmailWarmupDomainRule),
});

export type UpsertEmailWarmupConfigRequest = Static<
  typeof UpsertEmailWarmupConfigRequest
>;

export const EmailWarmupDayCount = Type.Object({
  day: Type.Number(),
  utcDate: Type.String(),
  limit: Type.Number(),
  sent: Type.Number(),
  deferred: Type.Number(),
  percent: Type.Number(),
  status: Type.Union([
    Type.Literal("past"),
    Type.Literal("today"),
    Type.Literal("future"),
  ]),
});

export type EmailWarmupDayCount = Static<typeof EmailWarmupDayCount>;

export const EmailWarmupBucketProgress = Type.Object({
  ruleId: Type.String(),
  bucketKey: Type.String(),
  domains: Type.Array(Type.String()),
  startDate: Type.String(),
  activeDay: Type.Number(),
  todaySent: Type.Number(),
  todayDeferred: Type.Number(),
  todayLimit: Type.Number(),
  todayPercent: Type.Number(),
  hourSent: Type.Number(),
  hourDeferred: Type.Number(),
  hourLimit: Type.Number(),
  hourPercent: Type.Number(),
  days1To30: Type.Array(EmailWarmupDayCount),
});

export type EmailWarmupBucketProgress = Static<
  typeof EmailWarmupBucketProgress
>;

export const EmailChannelSummary = Type.Object({
  id: Type.String(),
  workspaceId: Type.String(),
  name: Type.String(),
  type: WorkspaceWideEmailProviders,
  isDefault: Type.Boolean(),
  fromAddress: Type.Optional(Type.String()),
  hasCredentials: Type.Boolean(),
  configPreview: Type.Record(Type.String(), Type.String()),
  warmupEnabled: Type.Boolean(),
  warmupRulesCount: Type.Number(),
  todaySentTotal: Type.Number(),
  todayDeferredTotal: Type.Number(),
  createdAt: Type.String(),
  updatedAt: Type.String(),
});

export type EmailChannelSummary = Static<typeof EmailChannelSummary>;

export const EmailWarmupStatusResponse = Type.Object({
  channel: EmailChannelSummary,
  config: EmailWarmupConfigResource,
  currentUtcDate: Type.String(),
  currentUtcHour: Type.Number(),
  nextHourResetSeconds: Type.Number(),
  nextDayResetSeconds: Type.Number(),
  buckets: Type.Array(EmailWarmupBucketProgress),
});

export type EmailWarmupStatusResponse = Static<
  typeof EmailWarmupStatusResponse
>;

export const CreateEmailChannelRequest = Type.Object({
  workspaceId: Type.String(),
  name: Type.String({ minLength: 1 }),
  type: WorkspaceWideEmailProviders,
  config: Type.Record(Type.String(), Type.Unknown()),
  setDefault: Type.Optional(Type.Boolean()),
  fromAddress: Type.Optional(Type.String()),
});

export type CreateEmailChannelRequest = Static<
  typeof CreateEmailChannelRequest
>;

export const UpdateEmailChannelRequest = Type.Object({
  workspaceId: Type.String(),
  name: Type.Optional(Type.String({ minLength: 1 })),
  config: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  setDefault: Type.Optional(Type.Boolean()),
  fromAddress: Type.Optional(Type.String()),
});

export type UpdateEmailChannelRequest = Static<
  typeof UpdateEmailChannelRequest
>;

export const ISP_100K_PRESETS: Omit<EmailWarmupDomainRule, "id">[] = [
  {
    domains: ["gmail.com", "googlemail.com"],
    schedule: "1:5000, 3:10000, 7:20000, 10:40000, 15:70000, 20:100000",
    maxPerHour: 0,
  },
  {
    domains: ["outlook.com", "hotmail.com", "live.com", "msn.com"],
    schedule: "1:5000, 3:10000, 7:20000, 10:40000, 15:70000, 20:100000",
    maxPerHour: 0,
  },
  {
    domains: ["yahoo.com", "ymail.com", "aol.com"],
    schedule: "1:5000, 3:10000, 7:20000, 10:40000, 15:70000, 20:100000",
    maxPerHour: 0,
  },
  {
    domains: ["icloud.com", "me.com", "mac.com"],
    schedule: "1:2500, 3:5000, 7:10000, 10:20000, 15:35000, 20:50000",
    maxPerHour: 0,
  },
];

export function normalizeDomainList(domains: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of domains) {
    const cleaned = raw.trim().toLowerCase().replace(/^@/, "");
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

export function buildBucketKey(domains: string[]): string {
  const normalized = normalizeDomainList(domains);
  return normalized.length > 0 ? normalized.join(",") : OTHER_DOMAINS_BUCKET_KEY;
}

/**
 * Expands a Day 1-30 milestone schedule (e.g. "1:5000, 3:10000, 7:20000")
 * plus optional explicit per-day overrides into a 30-element array [day1..day30].
 */
export function expandDay1To30Schedule(
  scheduleStr: string,
  dailyCaps?: Record<string, number>,
): number[] {
  const milestones = new Map<number, number>();
  for (const part of scheduleStr.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [dayRaw, limitRaw] = trimmed.split(":");
    const day = Number.parseInt((dayRaw ?? "").trim(), 10);
    const limit = Number.parseInt((limitRaw ?? "").trim(), 10);
    if (
      !Number.isNaN(day) &&
      !Number.isNaN(limit) &&
      day >= 1 &&
      day <= 30 &&
      limit >= 0
    ) {
      milestones.set(day, limit);
    }
  }

  const result: number[] = [];
  let current = 0;
  for (let day = 1; day <= 30; day += 1) {
    const milestoneVal = milestones.get(day);
    if (milestoneVal !== undefined) {
      current = milestoneVal;
    }
    const override = dailyCaps?.[String(day)];
    if (typeof override === "number" && !Number.isNaN(override) && override >= 0) {
      result.push(Math.floor(override));
    } else {
      result.push(current);
    }
  }
  return result;
}

/**
 * Compresses a 30-day daily cap array into a compact milestone string
 * ("1:5000, 3:10000, ...").
 */
export function compressDailyCapsToSchedule(caps: number[]): string {
  const pairs: string[] = [];
  let prev: number | null = null;
  for (let i = 0; i < Math.min(30, caps.length); i += 1) {
    const val = Math.max(0, Math.floor(caps[i] ?? 0));
    if (i === 0 || val !== prev) {
      pairs.push(`${i + 1}:${val}`);
      prev = val;
    }
  }
  return pairs.join(", ");
}

export function computeEffectiveHourlyCap({
  dailyCap,
  explicitMaxPerHour,
  spreadEvenlyAcross24Hours,
}: {
  dailyCap: number;
  explicitMaxPerHour?: number;
  spreadEvenlyAcross24Hours: boolean;
}): number {
  if (explicitMaxPerHour && explicitMaxPerHour > 0) {
    return Math.floor(explicitMaxPerHour);
  }
  if (spreadEvenlyAcross24Hours && dailyCap > 0) {
    return Math.ceil(dailyCap / 24);
  }
  return 0;
}

export function formatUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addUtcDays(utcDateStr: string, offsetDays: number): string {
  const [yStr, mStr, dStr] = utcDateStr.split("-");
  const y = Number.parseInt(yStr ?? "", 10);
  const m = Number.parseInt(mStr ?? "", 10);
  const d = Number.parseInt(dStr ?? "", 10);
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return utcDateStr;
  }
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return formatUtcDate(dt);
}

/**
 * Returns 1-based active warmup day relative to startDate (UTC).
 * Returns 0 if startDate is in the future.
 */
export function computeActiveWarmupDay(
  startDateStr: string,
  now: Date = new Date(),
): number {
  const [yStr, mStr, dStr] = startDateStr.split("-");
  const y = Number.parseInt(yStr ?? "", 10);
  const m = Number.parseInt(mStr ?? "", 10);
  const d = Number.parseInt(dStr ?? "", 10);
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) {
    return 1;
  }
  const startUtcMs = Date.UTC(y, m - 1, d);
  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const diffDays = Math.floor((todayUtcMs - startUtcMs) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return 0;
  return diffDays + 1;
}
