import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { listJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** GET /api/jobs?includeDemo=1 — demo rows are excluded by default. */
export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "jobs:read");
  if (!auth.ok) return auth.response;

  const includeDemo = req.nextUrl.searchParams.get("includeDemo") === "1";
  const jobs = await listJobs({ includeDemo });

  return NextResponse.json(
    {
      jobs: jobs.map((job) => ({
        id: job.id,
        title: job.title,
        company: job.company,
        status: job.status,
        url: job.url,
        fitScore: job.fitScore,
        needsReview: job.needsReview,
        isDemo: job.isDemo,
        appliedAt: job.appliedAt?.toISOString() ?? null,
        createdAt: job.createdAt.toISOString(),
        workMode: job.workMode,
        salary: job.salary,
        payUsdMonth: job.payUsdMonth,
        tzGapHours: job.tzGapHours,
        hiresEthiopia: job.hiresEthiopia,
        contractType: job.contractType,
        jdText: job.jdText,
        keywords: job.keywords,
        missing: job.missing,
        contact: job.contact,
        deadline: job.deadline?.toISOString() ?? null,
        notes: job.notes,
        latestKitVersion: job.kits[0]?.version ?? null,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
