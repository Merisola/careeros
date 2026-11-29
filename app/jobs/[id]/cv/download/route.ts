import { NextRequest, NextResponse } from "next/server";
import { renderCvPdf } from "@/lib/pdf";
import { getKitVersion } from "@/lib/tailor";
import { materializeCv } from "@/lib/ui";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "cv"
  );
}

/**
 * Download the exact saved kit version requested by kitId.
 *
 * There is deliberately no "latest" fallback: an old link must keep resolving
 * to the same immutable snapshot even after newer versions exist.
 */
export async function GET(req: NextRequest, { params }: Params) {
  const jobId = parseId(params.id);
  const kitId = parseId(req.nextUrl.searchParams.get("kitId") ?? "");
  if (!jobId || !kitId) {
    return NextResponse.json(
      { error: "A job id and an exact kitId are required. PDFs are version-pinned." },
      { status: 400 },
    );
  }

  const version = await getKitVersion(jobId, kitId);
  if (!version) {
    return NextResponse.json(
      { error: "That kit version was not found for this job." },
      { status: 404 },
    );
  }

  // Materialise the CV in the data layer; the renderer only presents it.
  const cv = materializeCv(version.cv, version.blocks);

  const pdf = await renderCvPdf({
    cv,
    status: version.kit.status === "Approved" ? "Approved" : "Draft",
    version: version.kit.version,
    job: { company: version.job.company, title: version.job.title },
  });

  const name = version.cv.name || version.profile.name || "Candidate";
  const position = version.job.title;
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${slug(name)}-${slug(position)}-${date}.pdf`;

  return new Response(pdf as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
