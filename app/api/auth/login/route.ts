import { NextRequest, NextResponse } from "next/server";
import { clientIp } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  SESSION_COOKIE,
  createSessionToken,
  safeNextPath,
  sessionCookieOptions,
} from "@/lib/session";
import { constantTimeEqualStrings } from "@/lib/tokens";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const limit = checkRateLimit(`login:${clientIp(req)}`, 8, 15 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((limit.resetAt - Date.now()) / 1000)) } },
    );
  }

  const parsed = await readJsonBody(req, 4_096);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = (parsed.data ?? {}) as Record<string, unknown>;

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const expectedUser = "meron";
  const expectedPassword = process.env.APP_PASSWORD ?? "";

  if (!expectedPassword) {
    return NextResponse.json(
      { error: "Sign-in is not configured. Set APP_PASSWORD on the server." },
      { status: 500 },
    );
  }

  if (
    !constantTimeEqualStrings(username, expectedUser) ||
    !constantTimeEqualStrings(password, expectedPassword)
  ) {
    return NextResponse.json({ error: "Wrong username or password." }, { status: 401 });
  }

  const token = await createSessionToken();
  const next = safeNextPath(typeof body.next === "string" ? body.next : null);
  const response = NextResponse.json({ ok: true, next });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return response;
}
