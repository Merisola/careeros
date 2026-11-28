import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { handleRpc } from "@/lib/mcp";

// Stateless MCP over HTTP (JSON-RPC 2.0).
// Connect with: url = https://YOUR_APP/api/mcp, header Authorization: Bearer <token>
export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "mcp");
  if (!auth.ok) return auth.response;

  const message = await req.json().catch(() => null);
  if (!message) return NextResponse.json({ error: "invalid json" }, { status: 400 });

  const result = await handleRpc(message);
  if (!result) return new NextResponse(null, { status: 202 });
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
