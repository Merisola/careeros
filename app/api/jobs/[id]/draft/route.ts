import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { KitError, saveKitDraft } from "@/lib/tailor";
import { normalizeCv } from "@/lib/ui";
import type { KitCv } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Save an edited kit (CV + cover letter + portfolio angle + DM + follow-ups)
 * as a new immutable Draft version. The CV is fact-locked before it persists.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const parsed = await readJsonBody(req, 256_000);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = (parsed.data ?? {}) as Record<string, unknown>;

  const kitId = typeof body.kitId === "number" ? body.kitId : undefined;
  const cv: KitCv | undefined =
    body.cv && typeof body.cv === "object" ? normalizeCv(body.cv) : undefined;

  try {
    const result = await saveKitDraft(
      id,
      {
        ...(cv ? { cv } : {}),
        ...(typeof body.coverLetter === "string" ? { coverLetter: body.coverLetter } : {}),
        ...(typeof body.portfolioAngle === "string" ? { portfolioAngle: body.portfolioAngle } : {}),
        ...(typeof body.dm === "string" ? { dm: body.dm } : {}),
        ...(typeof body.followUp5 === "string" ? { followUp5: body.followUp5 } : {}),
        ...(typeof body.followUp12 === "string" ? { followUp12: body.followUp12 } : {}),
      },
      { kitId },
    );
    // Flatten save metadata onto the JobUI shape so existing clients keep working.
    return NextResponse.json(
      {
        ...result.job,
        skipped: result.meta.skipped,
        draftCount: result.meta.draftCount,
        nudge: result.meta.nudge,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof KitError) {
      const status = /not found|does not belong/i.test(error.message) ? 404 : 422;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Could not save the kit." }, { status: 500 });
  }
}
