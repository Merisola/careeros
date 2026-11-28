import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db, getProfile } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Rotate the "Secret MCP URL" key. Requires a valid Bearer token (mcp scope);
 * anyone holding only the ?key= secret cannot rotate it.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "mcp");
  if (!auth.ok) return auth.response;

  const profile = await getProfile();
  const mcpSecret = randomUUID();
  await db.profile.update({ where: { handle: profile.handle }, data: { mcpSecret } });

  return NextResponse.json({ mcpSecret }, { headers: { "Cache-Control": "no-store" } });
}
