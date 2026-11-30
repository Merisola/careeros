import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { KitError, tailorJob } from "@/lib/tailor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Params = { params: { id: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Generate a new immutable draft kit. Generation is never approval: the new
 * version starts as Draft and must pass fact-lock before it can be approved.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const parsed = await readJsonBody(req, 8_000);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = (parsed.data ?? {}) as Record<string, unknown>;
  const mode = body.mode === "draft" ? "draft" : "ai";

  try {
    const result = await tailorJob(id, { mode });
    return NextResponse.json(
      { job: result.job, kit: result.kit, meta: result.meta },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof KitError) {
      const status = /not found/i.test(error.message) ? 404 : 422;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Tailoring failed." }, { status: 500 });
  }
}
