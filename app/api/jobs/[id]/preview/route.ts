import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db, getProfile } from "@/lib/db";
import { readJsonBody } from "@/lib/http";
import { renderCvPdf, renderLetterPdf } from "@/lib/pdf";
import { materializeCv, normalizeCv, toProfileUI } from "@/lib/ui";
import type { KitCv } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Render a live preview PDF from unsaved edits — nothing is written to the
 * database. The client posts its working copy (CV and/or cover letter) and
 * receives an inline PDF (draft watermark) to view before saving/downloading.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:read");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const parsed = await readJsonBody(req, 256_000);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = (parsed.data ?? {}) as Record<string, unknown>;

  const type = body.type === "letter" ? "letter" : "cv";
  const cv: KitCv = body.cv && typeof body.cv === "object" ? normalizeCv(body.cv) : { blocks: [] };
  const letter = typeof body.coverLetter === "string" ? body.coverLetter : "";

  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id }, include: { kits: { orderBy: { version: "desc" }, take: 1 } } }),
  ]);
  if (!job) return NextResponse.json({ error: "Job not found." }, { status: 404 });

  const profile = toProfileUI(profileRow);
  const materialized = materializeCv(cv, profile.experienceBlocks);
  const version = job.kits[0]?.version ?? 0;

  const pdf =
    type === "letter"
      ? await renderLetterPdf({
          cv: materialized,
          letter,
          status: "Draft",
          job: { company: job.company, title: job.title },
        })
      : await renderCvPdf({
          cv: materialized,
          status: "Draft",
          version,
          job: { company: job.company, title: job.title },
        });

  return new Response(pdf as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="preview.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
