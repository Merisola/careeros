import { createHash } from "node:crypto";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "utm_name",
  "utm_reader",
  "utm_brand",
  "utm_social",
  "gclid",
  "dclid",
  "fbclid",
  "msclkid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "ref",
  "refid",
  "referrer",
  "source",
  "src",
  "trk",
  "trackingid",
  "tracking_id",
  "gh_src",
  "lever-source",
  "lever-origin",
  "origin",
]);

function linkedInJobId(url: URL): string | null {
  const fromPath = url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{5,})/i);
  if (fromPath) return fromPath[1];
  const fromQuery =
    url.searchParams.get("currentJobId") ?? url.searchParams.get("jobId");
  return fromQuery && /^\d{5,}$/.test(fromQuery) ? fromQuery : null;
}

function indeedJobKey(url: URL): string | null {
  const jk = url.searchParams.get("jk");
  if (jk && /^[a-z0-9]+$/i.test(jk)) return jk;
  const fromPath = url.pathname.match(/\/viewjob\/([a-z0-9]+)/i);
  return fromPath ? fromPath[1] : null;
}

/**
 * Canonical URL used only for duplicate detection.
 * Returns null for non-http(s) or unparseable input.
 *
 * Rules:
 * - lowercase host, drop default ports, fragments and tracking params
 * - LinkedIn: canonicalise to /jobs/view/<numeric id>
 * - Indeed: canonicalise to /viewjob?jk=<key>
 * - remaining query params are sorted so order does not create a duplicate
 * - trailing slashes are removed
 */
export function normalizeJobUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) return null;

  if (host === "linkedin.com" || host.endsWith(".linkedin.com")) {
    const id = linkedInJobId(url);
    if (id) return `https://www.linkedin.com/jobs/view/${id}`;
  }

  if (host === "indeed.com" || host.endsWith(".indeed.com")) {
    const key = indeedJobKey(url);
    if (key) return `${url.protocol}//${host}/viewjob?jk=${key.toLowerCase()}`;
  }

  const params = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    const lower = key.toLowerCase();
    if (TRACKING_PARAMS.has(lower) || lower.startsWith("utm_")) continue;
    params.append(key, value);
  }
  params.sort();

  let pathname = url.pathname.replace(/\/{2,}/g, "/");
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, "");

  const port =
    url.port && !((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80"))
      ? `:${url.port}`
      : "";
  const query = params.toString();
  return `${url.protocol}//${host}${port}${pathname}${query ? `?${query}` : ""}`;
}

export function dedupeKeyForUrl(raw: string): string | null {
  const normalized = normalizeJobUrl(raw);
  if (!normalized) return null;
  return createHash("sha256").update(normalized).digest("hex");
}
