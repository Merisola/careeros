import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, request } from "undici";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "metadata.google.internal.",
  "instance-data",
  "instance-data.ec2.internal",
]);

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

/** IPv4 and IPv6 addresses that must never be reachable from a user URL. */
export function isPrivateAddress(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, "").toLowerCase();

  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT, includes Alibaba metadata
    if (a === 169 && b === 254) return true; // link-local, AWS/GCP/Azure metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    return false;
  }

  if (isIP(ip) === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(ip)) return true; // link-local fe80::/10
    if (ip.startsWith("ff")) return true; // multicast
    if (ip.startsWith("2001:db8")) return true; // documentation
    if (ip.startsWith("64:ff9b")) return true; // NAT64
    if (ip.startsWith("::ffff:")) return isPrivateAddress(ip.slice(7));
    return false;
  }

  // Unknown address format: fail closed.
  return true;
}

function assertAllowedHostname(hostname: string): string {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw new UnsafeUrlError("URL has no hostname");
  if (BLOCKED_HOSTNAMES.has(host)) throw new UnsafeUrlError("Blocked hostname");
  if (BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new UnsafeUrlError("Blocked hostname");
  }
  return host;
}

export type PublicAddress = { address: string; family: 4 | 6 };

/** Resolve a hostname and reject private, loopback, link-local and metadata IPs. */
export async function resolvePublicAddress(hostname: string): Promise<PublicAddress> {
  const host = assertAllowedHostname(hostname);
  const bare = host.replace(/^\[|\]$/g, "");

  if (isIP(bare)) {
    if (isPrivateAddress(bare)) throw new UnsafeUrlError("Blocked private or loopback address");
    return { address: bare, family: isIP(bare) === 6 ? 6 : 4 };
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dnsLookup(bare, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError("Could not resolve hostname");
  }

  const publicAddresses = addresses.filter((entry) => !isPrivateAddress(entry.address));
  if (publicAddresses.length === 0) {
    throw new UnsafeUrlError("Hostname resolves only to private or loopback addresses");
  }
  const chosen = publicAddresses[0];
  return { address: chosen.address, family: chosen.family === 6 ? 6 : 4 };
}

/** Validate protocol, credentials and destination before a request or redirect. */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(raw);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Only http and https URLs are allowed");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("URLs with embedded credentials are not allowed");
  }
  await resolvePublicAddress(url.hostname);
  return url;
}

function safeLookup(hostname: string, options: any, callback: (...args: any[]) => void): void {
  resolvePublicAddress(hostname)
    .then(({ address, family }) => {
      if (options?.all) callback(null, [{ address, family }]);
      else callback(null, address, family);
    })
    .catch((error) => callback(error, null, 0));
}

export type SafeFetchOptions = {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  userAgent?: string;
};

export type SafeFetchResult = {
  text: string;
  url: string;
  status: number;
  contentType: string;
};

/**
 * Fetch a user-supplied URL without allowing SSRF.
 * - only http/https, no credentials
 * - DNS is pinned to a validated public IP through the connector
 * - redirects are followed manually and re-validated
 * - response size, redirect count and total time are capped
 */
export async function safeFetchText(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const maxBytes = options.maxBytes ?? 2_000_000;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRedirects = options.maxRedirects ?? 5;
  const deadline = Date.now() + timeoutMs;
  const agent = new Agent({ connect: { lookup: safeLookup as any } });

  let current = await assertPublicUrl(rawUrl);

  try {
    for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new UnsafeUrlError("Request timed out");

      const response = await request(current, {
        dispatcher: agent,
        maxRedirections: 0,
        headers: {
          "user-agent": options.userAgent ?? "CareerOS/1.0 (+job intake)",
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
        },
        signal: AbortSignal.timeout(remaining),
      });

      if (response.statusCode >= 300 && response.statusCode < 400) {
        const location = response.headers.location;
        const rawLocation = Array.isArray(location) ? location[0] : location;
        if (!rawLocation) throw new UnsafeUrlError("Redirect without a Location header");
        response.body.destroy();
        if (redirects === maxRedirects) throw new UnsafeUrlError("Too many redirects");
        current = await assertPublicUrl(new URL(rawLocation, current));
        continue;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.body.destroy();
        throw new UnsafeUrlError(`Remote server returned HTTP ${response.statusCode}`);
      }

      const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
      if (contentType && !/^(text\/|application\/(xhtml\+xml|json|ld\+json))/.test(contentType)) {
        response.body.destroy();
        throw new UnsafeUrlError("Remote server did not return a text page");
      }

      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of response.body) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buffer.length;
        if (total > maxBytes) {
          response.body.destroy();
          throw new UnsafeUrlError("Response is too large");
        }
        chunks.push(buffer);
      }

      return {
        text: Buffer.concat(chunks).toString("utf8"),
        url: current.toString(),
        status: response.statusCode,
        contentType,
      };
    }

    throw new UnsafeUrlError("Too many redirects");
  } finally {
    await agent.close().catch(() => undefined);
  }
}
