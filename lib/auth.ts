import { NextRequest, NextResponse } from "next/server";
import { db } from "./db";
import {
  constantTimeEqualStrings,
  hasScope,
  parseApiToken,
  verifyTokenHash,
} from "./tokens";

export type ApiAuth =
  | { kind: "legacy"; scopes: ["*"] }
  | { kind: "token"; tokenId: number; prefix: string; scopes: string[] };

export type AuthResult =
  | { ok: true; auth: ApiAuth }
  | { ok: false; response: NextResponse };

function unauthorized(message = "unauthorized"): AuthResult {
  return {
    ok: false,
    response: NextResponse.json(
      { error: message },
      { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="CareerOS"' } },
    ),
  };
}

function forbidden(message = "forbidden"): AuthResult {
  return { ok: false, response: NextResponse.json({ error: message }, { status: 403 }) };
}

/**
 * Every /api/* route outside Basic Auth must call this. The legacy API_TOKEN
 * env var keeps existing MCP clients working; new tokens are hashed in the DB.
 */
export async function requireApiAuth(
  req: NextRequest,
  requiredScope: string,
): Promise<AuthResult> {
  const header = req.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return unauthorized();
  const raw = header.slice(7).trim();
  if (!raw) return unauthorized();

  const legacy = process.env.API_TOKEN;
  if (legacy && constantTimeEqualStrings(raw, legacy)) {
    return { ok: true, auth: { kind: "legacy", scopes: ["*"] } };
  }

  const parsed = parseApiToken(raw);
  if (!parsed) return unauthorized();

  const record = await db.apiToken.findUnique({ where: { prefix: parsed.prefix } });
  if (!record || record.revokedAt) return unauthorized();
  if (!verifyTokenHash(raw, record.tokenHash)) return unauthorized();
  if (!hasScope(record.scopes, requiredScope)) return forbidden();

  const stale =
    !record.lastUsedAt || Date.now() - record.lastUsedAt.getTime() > 60_000;
  if (stale) {
    void db.apiToken
      .update({ where: { id: record.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);
  }

  return {
    ok: true,
    auth: { kind: "token", tokenId: record.id, prefix: record.prefix, scopes: record.scopes },
  };
}

export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
