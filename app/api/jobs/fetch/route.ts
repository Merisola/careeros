import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { fetchJobPage } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/**
 * Fetch a job posting by URL (reader fallback included) so the "Fetch from
 * link" action can populate the add-job form without saving yet.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "jobs:read");
  if (!auth.ok) return auth.response;

  const raw = req.nextUrl.searchParams.get("url") ?? "";
  let parsed: URL;
  try {
    parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad protocol");
  } catch {
    return NextResponse.json({ error: "invalid url" }, { status: 400 });
  }

  const page = await fetchJobPage(parsed.toString());
  if (!page) {
    const authwall = /(^|\.)linkedin\.com$/i.test(parsed.hostname);
    return NextResponse.json(
      {
        error: authwall
          ? "LinkedIn authwall detected — use the Anchor Tab clipper or paste the JD."
          : "Could not extract this page. Paste the JD instead.",
      },
      { status: 422 },
    );
  }

  return NextResponse.json(
    {
      url: page.extraction.url || parsed.toString(),
      jdText: page.extraction.jdText,
      title: page.extraction.title,
      company: page.extraction.company,
      needsReview: page.extraction.needsReview,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
