#!/usr/bin/env node
/**
 * Automated End-to-End Journey & Segment Trigger Tester for Dittofeed
 *
 * Exercises the real HTTP APIs, ClickHouse event ingestion & computed properties,
 * Temporal workflow worker, SMTP/Mailpit delivery, and Day 1-30 IP Warmup engine.
 *
 * Usage:
 *   node scripts/test-journey-triggers.mjs
 *   node scripts/test-journey-triggers.mjs --keep
 *   node scripts/test-journey-triggers.mjs --only=1,2,6
 *
 * Environment variables (optional):
 *   DITTOFEED_URL=http://localhost:3030
 *   DITTOFEED_PASSWORD=password
 *   MAILPIT_URL=http://localhost:8026
 *   SMTP_HOST=mailpit
 *   SMTP_PORT=1025
 */

import { randomUUID } from "crypto";

const BASE_URL = (process.env.DITTOFEED_URL || "http://localhost:3030").replace(
  /\/+$/,
  "",
);
const PASSWORD = process.env.DITTOFEED_PASSWORD || "password";
const MAILPIT_URL = (
  process.env.MAILPIT_URL || "http://localhost:8026"
).replace(/\/+$/, "");
const SMTP_HOST = process.env.SMTP_HOST || "mailpit";
const SMTP_PORT = process.env.SMTP_PORT || "1025";

const args = process.argv.slice(2);
const KEEP_RESOURCES = args.includes("--keep");
const onlyArg = args.find((a) => a.startsWith("--only="));
const ONLY_SET = onlyArg
  ? new Set(
      onlyArg
        .slice("--only=".length)
        .split(",")
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((n) => !Number.isNaN(n)),
    )
  : null;

const RUN_TAG = `e2e-${Date.now().toString(36)}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] ${msg}`);
}

async function pollUntil(fn, { timeoutMs = 45000, intervalMs = 1500, label }) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (e) {
      lastErr = e;
    }
    await sleep(intervalMs);
  }
  const suffix = lastErr ? ` (last error: ${lastErr.message})` : "";
  throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}${suffix}`);
}

class DittofeedClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = "";
    this.workspaceId = "";
    this.writeKeyAuth = "";
  }

  async login(password) {
    const res = await fetch(`${this.baseUrl}/api/public/single-tenant/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      throw new Error(`Login failed: HTTP ${res.status} ${await res.text()}`);
    }
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [res.headers.get("set-cookie")].filter(Boolean);
    this.cookie = setCookies
      .map((c) => c.split(";")[0])
      .filter(Boolean)
      .join("; ");
    if (!this.cookie) {
      throw new Error("Login succeeded but no session cookie was returned");
    }
  }

  async discoverWorkspaceId() {
    if (process.env.DITTOFEED_WORKSPACE_ID) {
      this.workspaceId = process.env.DITTOFEED_WORKSPACE_ID;
      return this.workspaceId;
    }
    const res = await fetch(`${this.baseUrl}/dashboard/journeys`, {
      headers: { Cookie: this.cookie },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch /dashboard/journeys: HTTP ${res.status}`);
    }
    const html = await res.text();
    const match = html.match(
      /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
    );
    if (!match) {
      throw new Error("Could not locate __NEXT_DATA__ to discover workspaceId");
    }
    const nextData = JSON.parse(match[1]);
    const ws =
      nextData?.props?.pageProps?.serverInitialState?.workspace?.value?.id;
    if (!ws) {
      throw new Error("Could not extract workspaceId from __NEXT_DATA__");
    }
    this.workspaceId = ws;
    return ws;
  }

  async ensureWriteKey() {
    let keys = await this.api("GET", "/api/settings/write-keys", {
      query: { workspaceId: this.workspaceId },
    });
    if (!Array.isArray(keys) || keys.length === 0) {
      await this.api("PUT", "/api/settings/write-keys", {
        body: {
          workspaceId: this.workspaceId,
          writeKeyName: "default-write-key",
        },
      });
      keys = await this.api("GET", "/api/settings/write-keys", {
        query: { workspaceId: this.workspaceId },
      });
    }
    const wk = keys[0];
    if (!wk?.secretId || !wk?.writeKeyValue) {
      throw new Error("Failed to obtain a valid workspace write key");
    }
    const encoded = Buffer.from(`${wk.secretId}:${wk.writeKeyValue}`).toString(
      "base64",
    );
    this.writeKeyAuth = `Basic ${encoded}`;
    return wk;
  }

  async api(method, path, { query, body, headers = {} } = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) {
          for (const item of v) url.searchParams.append(k, String(item));
        } else {
          url.searchParams.set(k, String(v));
        }
      }
    }
    const reqHeaders = {
      Cookie: this.cookie,
      ...headers,
    };
    let reqBody;
    if (body instanceof FormData) {
      reqBody = body;
    } else if (body !== undefined) {
      reqHeaders["Content-Type"] = "application/json";
      reqBody = JSON.stringify(body);
    }

    const res = await fetch(url, {
      method,
      headers: reqHeaders,
      body: reqBody,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(
        `${method} ${url.pathname} failed: HTTP ${res.status} — ${text}`,
      );
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async identify({ userId, traits }) {
    const res = await fetch(`${this.baseUrl}/api/public/apps/identify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: this.writeKeyAuth,
      },
      body: JSON.stringify({
        messageId: randomUUID(),
        userId,
        traits,
        timestamp: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      throw new Error(
        `identify failed: HTTP ${res.status} — ${await res.text()}`,
      );
    }
  }

  async track({ userId, event, properties = {} }) {
    const res = await fetch(`${this.baseUrl}/api/public/apps/track`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: this.writeKeyAuth,
      },
      body: JSON.stringify({
        messageId: randomUUID(),
        userId,
        event,
        properties,
        timestamp: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      throw new Error(`track failed: HTTP ${res.status} — ${await res.text()}`);
    }
  }

  async uploadSegmentCsv({ segmentId, csvText, append = false }) {
    const form = new FormData();
    form.append(
      "csv",
      new Blob([csvText], { type: "text/csv" }),
      "segment-users.csv",
    );
    return this.api("POST", "/api/segments/upload-csv", {
      body: form,
      headers: {
        "df-workspace-id": this.workspaceId,
        "df-segment-id": segmentId,
        "df-manual-segment-append": append ? "true" : "false",
      },
    });
  }
}

class MailpitClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
  }

  async listMessages() {
    const res = await fetch(`${this.baseUrl}/api/v1/messages?limit=200`);
    if (!res.ok) {
      throw new Error(`Mailpit listMessages failed: HTTP ${res.status}`);
    }
    const data = await res.json();
    return data.messages ?? [];
  }

  async findByRecipientAndSubject(email, subjectSubstring) {
    const msgs = await this.listMessages();
    const targetEmail = email.toLowerCase();
    return msgs.filter((m) => {
      const toMatch = (m.To ?? []).some(
        (t) => (t.Address || "").toLowerCase() === targetEmail,
      );
      const subjMatch =
        !subjectSubstring || (m.Subject || "").includes(subjectSubstring);
      return toMatch && subjMatch;
    });
  }

  async getMessageDetail(id) {
    const res = await fetch(`${this.baseUrl}/api/v1/message/${id}`);
    if (!res.ok) {
      throw new Error(`Mailpit getMessageDetail failed: HTTP ${res.status}`);
    }
    return res.json();
  }
}

async function main() {
  const df = new DittofeedClient(BASE_URL);
  const mailpit = new MailpitClient(MAILPIT_URL);

  const createdJourneys = [];
  const createdSegments = [];
  const createdTemplates = [];
  let createdTestChannelId = null;
  let previousDefaultChannelId = null;
  let previousDefaultFromAddress = undefined;

  async function createEmailTemplate({ name, subject, htmlBody }) {
    const id = randomUUID();
    const res = await df.api("PUT", "/api/content/templates", {
      body: {
        id,
        workspaceId: df.workspaceId,
        name: `[${RUN_TAG}] ${name}`,
        definition: {
          type: "Email",
          from: "autotest@dittofeed.local",
          subject,
          body: htmlBody,
        },
      },
    });
    createdTemplates.push(res.id);
    return res;
  }

  async function createSegment({ name, definition }) {
    const id = randomUUID();
    const res = await df.api("PUT", "/api/segments", {
      body: {
        id,
        workspaceId: df.workspaceId,
        name: `[${RUN_TAG}] ${name}`,
        definition,
      },
    });
    createdSegments.push(res.id);
    return res;
  }

  async function createRunningJourney({
    name,
    definition,
    canRunMultiple = false,
  }) {
    const id = randomUUID();
    const res = await df.api("PUT", "/api/journeys", {
      body: {
        id,
        workspaceId: df.workspaceId,
        name: `[${RUN_TAG}] ${name}`,
        status: "Running",
        canRunMultiple,
        definition,
      },
    });
    createdJourneys.push(res.id);
    return res;
  }

  async function waitForMailpitMessage(email, subjectSubstring, timeoutMs = 45000) {
    return pollUntil(
      async () => {
        const found = await mailpit.findByRecipientAndSubject(
          email,
          subjectSubstring,
        );
        return found.length > 0 ? found[0] : null;
      },
      {
        timeoutMs,
        intervalMs: 1500,
        label: `Mailpit email to ${email} containing "${subjectSubstring}"`,
      },
    );
  }

  async function waitForDeliveryRecorded({ journeyId, userId, timeoutMs = 30000 }) {
    return pollUntil(
      async () => {
        const res = await df.api("GET", "/api/deliveries", {
          query: {
            workspaceId: df.workspaceId,
            journeyId,
            limit: 50,
          },
        });
        const match = (res?.items ?? []).find((item) => item.userId === userId);
        return match || null;
      },
      {
        timeoutMs,
        intervalMs: 1500,
        label: `Delivery record for user=${userId} journey=${journeyId}`,
      },
    );
  }

  const results = [];

  async function runScenario(num, title, fn) {
    if (ONLY_SET && !ONLY_SET.has(num)) return;
    const start = Date.now();
    log(`--- Scenario ${num}: ${title} ---`);
    try {
      const detail = await fn();
      const elapsedSec = ((Date.now() - start) / 1000).toFixed(1);
      log(`PASS [Scenario ${num}] ${title} (${elapsedSec}s) — ${detail}`);
      results.push({ num, title, status: "PASS", elapsedSec, detail });
    } catch (e) {
      const elapsedSec = ((Date.now() - start) / 1000).toFixed(1);
      log(`FAIL [Scenario ${num}] ${title} (${elapsedSec}s) — ${e.message}`);
      results.push({ num, title, status: "FAIL", elapsedSec, detail: e.message });
    }
  }

  try {
    log(`Connecting to Dittofeed at ${BASE_URL} and Mailpit at ${MAILPIT_URL}`);
    await pollUntil(
      async () => {
        await df.login(PASSWORD);
        return true;
      },
      { timeoutMs: 45000, intervalMs: 2000, label: `Dittofeed login at ${BASE_URL}` },
    );
    await df.discoverWorkspaceId();
    await df.ensureWriteKey();
    log(`Authenticated! workspaceId=${df.workspaceId}`);

    // Verify Mailpit is reachable
    await mailpit.listMessages();

    // Save current default email channel & create a temporary Mailpit SMTP channel as default
    const existingChannelsResp = await df.api("GET", "/api/email-channels", {
      query: { workspaceId: df.workspaceId },
    });
    const prevDefault = (existingChannelsResp?.channels ?? []).find(
      (c) => c.isDefault,
    );
    if (prevDefault) {
      previousDefaultChannelId = prevDefault.id;
      previousDefaultFromAddress = prevDefault.fromAddress;
    }

    const smtpChannelResp = await df.api("POST", "/api/email-channels", {
      body: {
        workspaceId: df.workspaceId,
        name: `[${RUN_TAG}] SMTP Mailpit Tester`,
        type: "Smtp",
        config: {
          host: SMTP_HOST,
          port: SMTP_PORT,
        },
        setDefault: true,
        fromAddress: "autotest@dittofeed.local",
      },
    });
    createdTestChannelId = smtpChannelResp.channel.id;
    log(
      `Configured temporary default SMTP channel "${smtpChannelResp.channel.name}" (${SMTP_HOST}:${SMTP_PORT})`,
    );

    // =========================================================================
    // SCENARIO 1: Trait Segment Entry Trigger (+ Negative Control)
    // =========================================================================
    await runScenario(1, "Trait Segment Entry Trigger", async () => {
      const traitKey = `plan_${RUN_TAG.replace(/-/g, "_")}`;
      const proUserId = `${RUN_TAG}-s1-pro`;
      const freeUserId = `${RUN_TAG}-s1-free`;
      const proEmail = `${proUserId}@e2e.example`;
      const freeEmail = `${freeUserId}@e2e.example`;
      const subjectTag = `[${RUN_TAG}-S1] Pro Welcome`;

      const segment = await createSegment({
        name: "S1 Pro Users",
        definition: {
          entryNode: {
            id: randomUUID(),
            type: "Trait",
            path: traitKey,
            operator: { type: "Equals", value: "pro" },
          },
          nodes: [],
        },
      });

      const template = await createEmailTemplate({
        name: "S1 Pro Welcome",
        subject: `${subjectTag} for {{ user.firstName }}`,
        htmlBody:
          "<p>Welcome to Pro, {{ user.firstName }}! Triggered by Trait Segment.</p>",
      });

      const msgNodeId = randomUUID();
      const journey = await createRunningJourney({
        name: "S1 Trait Segment Journey",
        definition: {
          entryNode: {
            type: "EntryNode",
            segment: segment.id,
            child: msgNodeId,
          },
          exitNode: { type: "ExitNode" },
          nodes: [
            {
              type: "MessageNode",
              id: msgNodeId,
              name: "Send Pro Welcome",
              child: "ExitNode",
              variant: {
                type: "Email",
                templateId: template.id,
              },
            },
          ],
        },
      });

      await df.identify({
        userId: proUserId,
        traits: { email: proEmail, firstName: "Alice", [traitKey]: "pro" },
      });
      await df.identify({
        userId: freeUserId,
        traits: { email: freeEmail, firstName: "Bob", [traitKey]: "free" },
      });

      const mail = await waitForMailpitMessage(proEmail, subjectTag, 60000);
      if (!mail.Subject.includes("Alice")) {
        throw new Error(`Expected Liquid rendering "Alice", got "${mail.Subject}"`);
      }

      const delivery = await waitForDeliveryRecorded({
        journeyId: journey.id,
        userId: proUserId,
      });

      const stats = await df.api("GET", "/api/journeys/stats", {
        query: {
          workspaceId: df.workspaceId,
          "journeyIds[]": [journey.id],
        },
      });

      const freeMails = await mailpit.findByRecipientAndSubject(
        freeEmail,
        subjectTag,
      );
      if (freeMails.length > 0) {
        throw new Error("Negative control (free user) unexpectedly triggered!");
      }

      return `pro user delivered (msg=${mail.ID}, deliveryStatus=${delivery.status}, statsCount=${stats?.journeyStats?.length ?? 0}); free control=0`;
    });

    // =========================================================================
    // SCENARIO 2: Event Entry Trigger (Instant)
    // =========================================================================
    await runScenario(2, "Event Entry Trigger (Instant)", async () => {
      const eventName = `order_completed_${RUN_TAG}`;
      const userId = `${RUN_TAG}-s2-buyer`;
      const email = `${userId}@e2e.example`;
      const subjectTag = `[${RUN_TAG}-S2] Order Receipt`;

      const template = await createEmailTemplate({
        name: "S2 Order Receipt",
        subject: `${subjectTag} - Hi {{ user.firstName }}`,
        htmlBody: "<p>Thanks for your order, {{ user.firstName }}!</p>",
      });

      const msgNodeId = randomUUID();
      const journey = await createRunningJourney({
        name: "S2 Event Entry Journey",
        definition: {
          entryNode: {
            type: "EventEntryNode",
            event: eventName,
            child: msgNodeId,
          },
          exitNode: { type: "ExitNode" },
          nodes: [
            {
              type: "MessageNode",
              id: msgNodeId,
              name: "Send Receipt",
              child: "ExitNode",
              variant: {
                type: "Email",
                templateId: template.id,
              },
            },
          ],
        },
      });

      // Identify email/firstName first and allow properties to settle
      await df.identify({
        userId,
        traits: { email, firstName: "Diana" },
      });
      // Wait for user email property to be computed so EventEntry can resolve email
      await pollUntil(
        async () => {
          const usersRes = await df.api("POST", "/api/users", {
            body: {
              workspaceId: df.workspaceId,
              userIds: [userId],
            },
          });
          const u = usersRes?.users?.[0];
          const props = Object.values(u?.properties ?? {});
          return props.some((p) => p.name === "email" && p.value === email);
        },
        { timeoutMs: 45000, intervalMs: 1500, label: "S2 user email property sync" },
      );

      const triggerStart = Date.now();
      await df.track({
        userId,
        event: eventName,
        properties: { orderId: "ORD-9001", amount: 149 },
      });

      const mail = await waitForMailpitMessage(email, subjectTag, 30000);
      const triggerLatencySec = ((Date.now() - triggerStart) / 1000).toFixed(1);
      await waitForDeliveryRecorded({ journeyId: journey.id, userId });

      return `instant event trigger delivered in ${triggerLatencySec}s (subject="${mail.Subject}")`;
    });

    // =========================================================================
    // SCENARIO 3: Segment Split Branching (VIP vs Standard)
    // =========================================================================
    await runScenario(3, "Segment Split Branching (VIP vs Standard)", async () => {
      const vipTrait = `vip_${RUN_TAG.replace(/-/g, "_")}`;
      const eligibleTrait = `eligible_${RUN_TAG.replace(/-/g, "_")}`;
      const vipUserId = `${RUN_TAG}-s3-vip`;
      const stdUserId = `${RUN_TAG}-s3-std`;
      const vipEmail = `${vipUserId}@e2e.example`;
      const stdEmail = `${stdUserId}@e2e.example`;

      const eligibleSegment = await createSegment({
        name: "S3 Eligible Segment",
        definition: {
          entryNode: {
            id: randomUUID(),
            type: "Trait",
            path: eligibleTrait,
            operator: { type: "Equals", value: "yes" },
          },
          nodes: [],
        },
      });

      const vipSegment = await createSegment({
        name: "S3 VIP Segment",
        definition: {
          entryNode: {
            id: randomUUID(),
            type: "Trait",
            path: vipTrait,
            operator: { type: "Equals", value: "yes" },
          },
          nodes: [],
        },
      });

      const vipSubject = `[${RUN_TAG}-S3] VIP Offer`;
      const stdSubject = `[${RUN_TAG}-S3] Standard Offer`;

      const vipTemplate = await createEmailTemplate({
        name: "S3 VIP Offer",
        subject: vipSubject,
        htmlBody: "<p>Exclusive VIP 40% off!</p>",
      });
      const stdTemplate = await createEmailTemplate({
        name: "S3 Standard Offer",
        subject: stdSubject,
        htmlBody: "<p>Standard 10% off!</p>",
      });

      const splitNodeId = randomUUID();
      const vipMsgNodeId = randomUUID();
      const stdMsgNodeId = randomUUID();

      await createRunningJourney({
        name: "S3 Segment Split Journey",
        definition: {
          entryNode: {
            type: "EntryNode",
            segment: eligibleSegment.id,
            child: splitNodeId,
          },
          exitNode: { type: "ExitNode" },
          nodes: [
            {
              type: "SegmentSplitNode",
              id: splitNodeId,
              name: "Is VIP?",
              variant: {
                type: "Boolean",
                segment: vipSegment.id,
                trueChild: vipMsgNodeId,
                falseChild: stdMsgNodeId,
              },
            },
            {
              type: "MessageNode",
              id: vipMsgNodeId,
              name: "Send VIP Email",
              child: "ExitNode",
              variant: { type: "Email", templateId: vipTemplate.id },
            },
            {
              type: "MessageNode",
              id: stdMsgNodeId,
              name: "Send Standard Email",
              child: "ExitNode",
              variant: { type: "Email", templateId: stdTemplate.id },
            },
          ],
        },
      });

      // Pre-compute VIP trait first so VIP membership is already assigned when users enter eligibleSegment
      await df.identify({
        userId: vipUserId,
        traits: { email: vipEmail, [vipTrait]: "yes" },
      });
      await df.identify({
        userId: stdUserId,
        traits: { email: stdEmail, [vipTrait]: "no" },
      });

      await pollUntil(
        async () => {
          const vipRes = await df.api("POST", "/api/users", {
            body: {
              workspaceId: df.workspaceId,
              segmentFilter: [vipSegment.id],
              userIds: [vipUserId],
            },
          });
          return (vipRes?.users?.length ?? 0) === 1;
        },
        {
          timeoutMs: 60000,
          intervalMs: 2000,
          label: "S3 VIP segment pre-assignment",
        },
      );

      // Now enroll both into eligibleSegment to trigger the SegmentSplit journey
      await df.identify({
        userId: vipUserId,
        traits: { email: vipEmail, [vipTrait]: "yes", [eligibleTrait]: "yes" },
      });
      await df.identify({
        userId: stdUserId,
        traits: { email: stdEmail, [vipTrait]: "no", [eligibleTrait]: "yes" },
      });

      const [vipMail, stdMail] = await Promise.all([
        waitForMailpitMessage(vipEmail, vipSubject, 60000),
        waitForMailpitMessage(stdEmail, stdSubject, 60000),
      ]);

      // Verify no cross-branch leakage
      const vipWrong = await mailpit.findByRecipientAndSubject(
        vipEmail,
        stdSubject,
      );
      const stdWrong = await mailpit.findByRecipientAndSubject(
        stdEmail,
        vipSubject,
      );
      if (vipWrong.length > 0 || stdWrong.length > 0) {
        throw new Error("Segment split routed user to wrong branch!");
      }

      return `VIP→"${vipMail.Subject}", Standard→"${stdMail.Subject}"`;
    });

    // =========================================================================
    // SCENARIO 4: Manual Segment CSV Upload Trigger
    // =========================================================================
    await runScenario(4, "Manual Segment CSV Upload Trigger", async () => {
      const userId = `${RUN_TAG}-s4-csvuser`;
      const email = `${userId}@e2e.example`;
      const subjectTag = `[${RUN_TAG}-S4] CSV Manual Trigger`;

      const manualSegment = await createSegment({
        name: "S4 Manual CSV Segment",
        definition: {
          entryNode: {
            id: randomUUID(),
            type: "Manual",
            version: 1,
          },
          nodes: [],
        },
      });

      const template = await createEmailTemplate({
        name: "S4 Manual CSV Email",
        subject: `${subjectTag} for {{ user.firstName }}`,
        htmlBody: "<p>Hello {{ user.firstName }}, uploaded via CSV!</p>",
      });

      const msgNodeId = randomUUID();
      const journey = await createRunningJourney({
        name: "S4 Manual CSV Journey",
        definition: {
          entryNode: {
            type: "EntryNode",
            segment: manualSegment.id,
            child: msgNodeId,
          },
          exitNode: { type: "ExitNode" },
          nodes: [
            {
              type: "MessageNode",
              id: msgNodeId,
              name: "Send CSV Welcome",
              child: "ExitNode",
              variant: { type: "Email", templateId: template.id },
            },
          ],
        },
      });

      const csv = `id,email,firstName\n${userId},${email},Carlos\n`;
      await df.uploadSegmentCsv({
        segmentId: manualSegment.id,
        csvText: csv,
        append: false,
      });

      const mail = await waitForMailpitMessage(email, subjectTag, 60000);
      if (!mail.Subject.includes("Carlos")) {
        throw new Error(
          `Expected CSV trait "Carlos" in subject, got "${mail.Subject}"`,
        );
      }
      await waitForDeliveryRecorded({ journeyId: journey.id, userId });

      return `CSV upload triggered journey & rendered "${mail.Subject}"`;
    });

    // =========================================================================
    // SCENARIO 5: Wait-For Node (Satisfied Branch vs Timeout Branch)
    // =========================================================================
    await runScenario(
      5,
      "Wait-For Node (Satisfied vs Timeout Branch)",
      async () => {
        const enrolledTrait = `enrolled_${RUN_TAG.replace(/-/g, "_")}`;
        const verifiedTrait = `verified_${RUN_TAG.replace(/-/g, "_")}`;
        const fastUserId = `${RUN_TAG}-s5-fast`;
        const slowUserId = `${RUN_TAG}-s5-slow`;
        const fastEmail = `${fastUserId}@e2e.example`;
        const slowEmail = `${slowUserId}@e2e.example`;

        const enrolledSegment = await createSegment({
          name: "S5 Enrolled Segment",
          definition: {
            entryNode: {
              id: randomUUID(),
              type: "Trait",
              path: enrolledTrait,
              operator: { type: "Equals", value: "yes" },
            },
            nodes: [],
          },
        });

        const verifiedSegment = await createSegment({
          name: "S5 Verified Segment",
          definition: {
            entryNode: {
              id: randomUUID(),
              type: "Trait",
              path: verifiedTrait,
              operator: { type: "Equals", value: "true" },
            },
            nodes: [],
          },
        });

        const matchedSubject = `[${RUN_TAG}-S5] Verified Success`;
        const timeoutSubject = `[${RUN_TAG}-S5] Reminder Timeout`;

        const matchedTpl = await createEmailTemplate({
          name: "S5 Verified",
          subject: matchedSubject,
          htmlBody: "<p>Thanks for verifying!</p>",
        });
        const timeoutTpl = await createEmailTemplate({
          name: "S5 Timeout",
          subject: timeoutSubject,
          htmlBody: "<p>Please complete verification!</p>",
        });

        const waitForNodeId = randomUUID();
        const matchedNodeId = randomUUID();
        const timeoutNodeId = randomUUID();

        await createRunningJourney({
          name: "S5 WaitFor Journey",
          definition: {
            entryNode: {
              type: "EntryNode",
              segment: enrolledSegment.id,
              child: waitForNodeId,
            },
            exitNode: { type: "ExitNode" },
            nodes: [
              {
                type: "WaitForNode",
                id: waitForNodeId,
                timeoutSeconds: 25,
                timeoutChild: timeoutNodeId,
                segmentChildren: [
                  {
                    id: matchedNodeId,
                    segmentId: verifiedSegment.id,
                  },
                ],
              },
              {
                type: "MessageNode",
                id: matchedNodeId,
                name: "Send Verified",
                child: "ExitNode",
                variant: { type: "Email", templateId: matchedTpl.id },
              },
              {
                type: "MessageNode",
                id: timeoutNodeId,
                name: "Send Timeout Reminder",
                child: "ExitNode",
                variant: { type: "Email", templateId: timeoutTpl.id },
              },
            ],
          },
        });

        // Enroll both users into the journey (fastUser also gets verified, slowUser times out)
        await df.identify({
          userId: fastUserId,
          traits: {
            email: fastEmail,
            [enrolledTrait]: "yes",
            [verifiedTrait]: "true",
          },
        });
        await df.identify({
          userId: slowUserId,
          traits: {
            email: slowEmail,
            [enrolledTrait]: "yes",
          },
        });

        const [fastMail, slowMail] = await Promise.all([
          waitForMailpitMessage(fastEmail, matchedSubject, 75000),
          waitForMailpitMessage(slowEmail, timeoutSubject, 75000),
        ]);

        return `fastUser→"${fastMail.Subject}", slowUser→"${slowMail.Subject}"`;
      },
    );

    // =========================================================================
    // SCENARIO 6: IP Warmup Per-Domain Daily Cap & Deferral Enforcement
    // =========================================================================
    await runScenario(
      6,
      "IP Warmup Per-Domain Cap & Deferral Trigger",
      async () => {
        const warmupDomain = `warmup-${RUN_TAG}.example`;
        const triggerEvent = `warmup_send_${RUN_TAG}`;
        const u1 = `${RUN_TAG}-s6-u1`;
        const u2 = `${RUN_TAG}-s6-u2`;
        const e1 = `first@${warmupDomain}`;
        const e2 = `second@${warmupDomain}`;
        const subjectTag = `[${RUN_TAG}-S6] Warmup Test`;

        const todayUtc = new Date().toISOString().slice(0, 10);
        await df.api("PUT", `/api/email-channels/${createdTestChannelId}/warmup`, {
          body: {
            workspaceId: df.workspaceId,
            enabled: true,
            defaultStartDate: todayUtc,
            spreadEvenlyAcross24Hours: false,
            defaultDailyLimit: 0,
            defaultHourlyLimit: 0,
            requeueJitterSeconds: 1,
            domainRules: [
              {
                id: "rule-e2e-warmup",
                domains: [warmupDomain],
                schedule: "1:1, 2:10",
                maxPerHour: 1,
              },
            ],
          },
        });

        const template = await createEmailTemplate({
          name: "S6 Warmup Email",
          subject: subjectTag,
          htmlBody: "<p>Testing Day 1 warmup cap=1!</p>",
        });

        const msgNodeId = randomUUID();
        await createRunningJourney({
          name: "S6 IP Warmup Journey",
          definition: {
            entryNode: {
              type: "EventEntryNode",
              event: triggerEvent,
              child: msgNodeId,
            },
            exitNode: { type: "ExitNode" },
            nodes: [
              {
                type: "MessageNode",
                id: msgNodeId,
                name: "Warmup Email",
                child: "ExitNode",
                retryCount: 1,
                variant: { type: "Email", templateId: template.id },
              },
            ],
          },
        });

        await df.identify({ userId: u1, traits: { email: e1 } });
        await df.identify({ userId: u2, traits: { email: e2 } });

        await pollUntil(
          async () => {
            const res = await df.api("POST", "/api/users", {
              body: {
                workspaceId: df.workspaceId,
                userIds: [u1, u2],
              },
            });
            const users = res?.users ?? [];
            return (
              users.length === 2 &&
              users.every((u) =>
                Object.values(u.properties ?? {}).some(
                  (p) => p.name === "email" && Boolean(p.value),
                ),
              )
            );
          },
          { timeoutMs: 45000, intervalMs: 1500, label: "S6 emails synced" },
        );

        // Send 1st user -> should succeed immediately (1/1)
        await df.track({ userId: u1, event: triggerEvent });
        await waitForMailpitMessage(e1, subjectTag, 30000);

        // Send 2nd user -> should hit Day 1 cap=1 and defer
        await df.track({ userId: u2, event: triggerEvent });

        const warmupBucket = await pollUntil(
          async () => {
            const status = await df.api(
              "GET",
              `/api/email-channels/${createdTestChannelId}/warmup`,
              { query: { workspaceId: df.workspaceId } },
            );
            const b = (status?.buckets ?? []).find(
              (x) => x.bucketKey === warmupDomain,
            );
            return b && b.todaySent === 1 && b.todayDeferred >= 1 ? b : null;
          },
          {
            timeoutMs: 30000,
            intervalMs: 1500,
            label: `Warmup counters todaySent=1, todayDeferred>=1 for ${warmupDomain}`,
          },
        );

        const secondMails = await mailpit.findByRecipientAndSubject(
          e2,
          subjectTag,
        );
        if (secondMails.length > 0) {
          throw new Error("2nd email bypassed Day 1 warmup cap=1!");
        }

        return `1st delivered, 2nd deferred (Day ${warmupBucket.activeDay}: sent=${warmupBucket.todaySent}/${warmupBucket.todayLimit}, deferred=${warmupBucket.todayDeferred})`;
      },
    );
  } finally {
    // Restore default email channel and clean up temporary test resources unless --keep
    if (!KEEP_RESOURCES) {
      log("Cleaning up temporary test resources...");
      if (previousDefaultChannelId) {
        await df
          .api("PUT", `/api/email-channels/${previousDefaultChannelId}`, {
            body: {
              workspaceId: df.workspaceId,
              setDefault: true,
              fromAddress: previousDefaultFromAddress,
            },
          })
          .catch(() => {});
      }
      if (createdTestChannelId) {
        await df
          .api("DELETE", `/api/email-channels/${createdTestChannelId}`, {
            query: { workspaceId: df.workspaceId },
          })
          .catch(() => {});
      }
      for (const id of createdJourneys) {
        await df
          .api("DELETE", "/api/journeys", {
            body: { workspaceId: df.workspaceId, id },
          })
          .catch(() => {});
      }
      for (const id of createdSegments) {
        await df
          .api("DELETE", "/api/segments", {
            body: { workspaceId: df.workspaceId, id },
          })
          .catch(() => {});
      }
      for (const id of createdTemplates) {
        await df
          .api("DELETE", "/api/content/templates", {
            body: { workspaceId: df.workspaceId, id, type: "Email" },
          })
          .catch(() => {});
      }
      log("Cleanup complete.");
    } else {
      log("--keep flag set: retaining test resources in dashboard for inspection.");
    }
  }

  // Print summary table
  console.log("\n================ JOURNEY TRIGGER E2E TEST SUMMARY ================");
  for (const r of results) {
    console.log(
      `  [${r.status}] Scenario ${r.num} (${r.elapsedSec}s) — ${r.title}\n         ${r.detail}`,
    );
  }
  const passed = results.filter((r) => r.status === "PASS").length;
  const failed = results.length - passed;
  console.log(
    `==================================================================\n  Total: ${results.length} | Passed: ${passed} | Failed: ${failed}\n`,
  );

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal error running journey trigger tests:", err);
  process.exit(1);
});
