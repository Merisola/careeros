import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getProgress } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** GET /api/progress — weekly goal, applied-this-week, follow-ups due, pipeline. */
export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "jobs:read");
  if (!auth.ok) return auth.response;
  return NextResponse.json(await getProgress(), { headers: { "Cache-Control": "no-store" } });
}
