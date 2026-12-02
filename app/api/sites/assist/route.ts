import { NextRequest, NextResponse } from "next/server";
import { clientIp, requireApiAuth } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import { assistSitesCommand, normalizeJobSites } from "@/lib/sites";

export const dynamic = "force-dynamic";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization,content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { ...cors, "Cache-Control": "no-store" } });
}

export const OPTIONS = () => new NextResponse(null, { status: 204, headers: cors });

/**
 * LLM-backed site-command interpreter. Bearer-token verified (same gate as
 * /api/profile PUT) and rate-limited because it spends AI quota.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) {
    const response = auth.response;
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
    return response;
  }

  const limitKey = `sites:assist:${clientIp(req)}:${auth.auth.kind === "token" ? auth.auth.prefix : "legacy"}`;
  const limit = checkRateLimit(limitKey, 30, 60_000);
  if (!limit.allowed) {
    return json({ error: "rate_limited", retryAfter: Math.ceil((limit.resetAt - Date.now()) / 1000) }, 429);
  }

  const parsed = await readJsonBody(req, 64_000);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  const body = (parsed.data ?? {}) as Record<string, unknown>;

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return json({ error: "text is required" }, 400);

  const sites = normalizeJobSites(body.sites);

  const command = await assistSitesCommand(text, sites);
  if (!command) return json({ error: "Could not understand that command." }, 422);

  return json(command);
}
