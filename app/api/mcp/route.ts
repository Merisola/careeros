import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { handleRpc } from "@/lib/mcp";
import { constantTimeEqualStrings } from "@/lib/tokens";

// Stateless MCP over HTTP (JSON-RPC 2.0).
// Auth: either Authorization: Bearer <token>, or ?key=<secret> (the "Secret MCP
// URL" form pasted into a custom MCP connector).
export const dynamic = "force-dynamic";

async function keyIsValid(key: string): Promise<boolean> {
  if (!key) return false;
  const profile = await db.profile.findUnique({
    where: { handle: "meron" },
    select: { mcpSecret: true },
  });
  return !!profile?.mcpSecret && constantTimeEqualStrings(key, profile.mcpSecret);
}

export async function POST(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (key) {
    if (!(await keyIsValid(key))) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  } else {
    const auth = await requireApiAuth(req, "mcp");
    if (!auth.ok) return auth.response;
  }

  const message = await req.json().catch(() => null);
  if (!message) return NextResponse.json({ error: "invalid json" }, { status: 400 });

  const result = await handleRpc(message);
  if (!result) return new NextResponse(null, { status: 202 });
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
