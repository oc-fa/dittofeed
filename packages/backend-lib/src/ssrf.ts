import * as dns from "dns";
import * as http from "http";
import * as https from "https";
import * as net from "net";

export const MAX_WEBHOOK_RESPONSE_BODY_BYTES = 16 * 1024;

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (Loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (Link-local / Cloud Metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & Reserved (224.0.0.0/4+)
  return false;
}

function isPrivateOrReservedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split("%")[0] ?? "";
  if (!ip) return true;
  if (ip === "::" || ip === "::1") return true; // Unspecified / Loopback
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice("::ffff:".length);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIpv4(mapped);
    }
    return true;
  }
  const firstGroup = ip.split(":")[0] ?? "";
  const firstHex = Number.parseInt(firstGroup, 16);
  if (Number.isNaN(firstHex)) return true;
  // fc00::/7 (Unique Local Address)
  if ((firstHex & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-local)
  if ((firstHex & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (Multicast)
  if ((firstHex & 0xff00) === 0xff00) return true;
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) return isPrivateOrReservedIpv6(ip);
  return true;
}

export interface ValidatedWebhookTarget {
  parsedUrl: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
  httpAgent: http.Agent;
  httpsAgent: https.Agent;
}

/**
 * Validates an outbound webhook URL against SSRF (enforces http/https,
 * resolves DNS, blocks loopback/private/link-local/metadata/multicast IPs,
 * and returns pinned http/https agents to prevent DNS rebinding).
 */
export async function validateAndPinWebhookUrl(
  rawUrl: string,
): Promise<ValidatedWebhookTarget> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error("Invalid webhook URL.");
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error(
      `Unsupported webhook URL protocol "${parsedUrl.protocol}". Only http: and https: are allowed.`,
    );
  }

  const hostname = parsedUrl.hostname.replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new Error("Webhook URL is missing a hostname.");
  }

  const lowerHost = hostname.toLowerCase();
  if (
    lowerHost === "localhost" ||
    lowerHost.endsWith(".localhost") ||
    lowerHost.endsWith(".local") ||
    lowerHost.endsWith(".internal")
  ) {
    throw new Error(`Blocked internal webhook hostname "${hostname}".`);
  }

  let resolvedRecords: { address: string; family: number }[];
  const literalVersion = net.isIP(hostname);
  if (literalVersion === 4 || literalVersion === 6) {
    resolvedRecords = [{ address: hostname, family: literalVersion }];
  } else {
    resolvedRecords = await dns.promises.lookup(hostname, {
      all: true,
      verbatim: true,
    });
  }

  if (!resolvedRecords.length) {
    throw new Error(`Unable to resolve webhook hostname "${hostname}".`);
  }

  for (const record of resolvedRecords) {
    if (isBlockedIpAddress(record.address)) {
      throw new Error(
        `Webhook target "${hostname}" resolves to a blocked private or internal IP address.`,
      );
    }
  }

  const primary = resolvedRecords[0]!;
  const pinnedAddress = primary.address;
  const pinnedFamily: 4 | 6 = primary.family === 6 ? 6 : 4;

  const pinnedLookup = (
    _host: string,
    _opts: unknown,
    cb: (err: NodeJS.ErrnoException | null, address: string, family: number) => void,
  ) => {
    cb(null, pinnedAddress, pinnedFamily);
  };

  return {
    parsedUrl,
    pinnedAddress,
    pinnedFamily,
    httpAgent: new http.Agent({ lookup: pinnedLookup }),
    httpsAgent: new https.Agent({ lookup: pinnedLookup }),
  };
}

export function truncateWebhookResponseBody(body: unknown): unknown {
  if (body === undefined || body === null) return body;
  if (typeof body === "string") {
    return body.length > MAX_WEBHOOK_RESPONSE_BODY_BYTES
      ? `${body.slice(0, MAX_WEBHOOK_RESPONSE_BODY_BYTES)}... [truncated]`
      : body;
  }
  try {
    const serialized = JSON.stringify(body);
    if (serialized.length > MAX_WEBHOOK_RESPONSE_BODY_BYTES) {
      return `${serialized.slice(0, MAX_WEBHOOK_RESPONSE_BODY_BYTES)}... [truncated]`;
    }
  } catch {
    return "[unserializable response body]";
  }
  return body;
}
