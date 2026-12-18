import { NextRequest, NextResponse } from "next/server";
import { clientIp, requireApiAuth } from "@/lib/auth";
import { extractJob } from "@/lib/extract";
import { readJsonBody } from "@/lib/http";
import { createJobDetailed, fetchJobPage } from "@/lib/jobs";
import { checkRateLimit } from "@/lib/rate-limit";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization,content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { ...cors, "Cache-Control": "no-store", ...extra },
  });
}

export const OPTIONS = () => new NextResponse(null, { status: 204, headers: cors });

// Bookmarklet / Anchor Tab target:
// POST { url, title, innerText, jsonLd?, html? } with Authorization: Bearer <token>.
// Optional overrides: role, company, workMode, salary, contact.
export async function POST(req: NextRequest) {
  const auth = await requireApiAuth(req, "intake:write");
  if (!auth.ok) {
    const response = auth.response;
    for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
    return response;
  }

  const limitKey = `intake:${clientIp(req)}:${auth.auth.kind === "token" ? auth.auth.prefix : "legacy"}`;
  const limit = checkRateLimit(limitKey, 30, 60_000);
  if (!limit.allowed) {
    return json(
      { error: "rate_limited", retryAfter: Math.ceil((limit.resetAt - Date.now()) / 1000) },
      429,
      { "Retry-After": String(Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))) },
    );
  }

  const parsed = await readJsonBody(req, 512_000);
  if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
  if (!parsed.data || typeof parsed.data !== "object" || Array.isArray(parsed.data)) {
    return json({ error: "JSON body must be an object" }, 400);
  }

  const body = parsed.data as Record<string, unknown>;
  const url = typeof body.url === "string" ? body.url.trim() : "";
  const innerText = typeof body.innerText === "string" ? body.innerText : "";
  const html = typeof body.html === "string" ? body.html : "";
  const jsonLd = body.jsonLd;
  const hasText = !!innerText.trim() || !!html.trim() || jsonLd !== undefined;

  if (!hasText && !url) {
    return json({ error: "innerText, html, jsonLd, or url is required" }, 400);
  }

  let extraction;
  try {
    if (hasText) {
      extraction = await extractJob({
        url,
        title: typeof body.title === "string" ? body.title : "",
        innerText,
        html,
        jsonLd,
        role: typeof body.role === "string" ? body.role : "",
        company: typeof body.company === "string" ? body.company : "",
        workMode: typeof body.workMode === "string" ? body.workMode : "",
        salary: typeof body.salary === "string" ? body.salary : "",
        contact: typeof body.contact === "string" ? body.contact : "",
      });
    } else {
      // URL-only: read the page server-side (reader fallback included).
      const page = await fetchJobPage(url);
      if (!page) {
        return json({ error: "Could not read that page. Paste the job description instead." }, 422);
      }
      extraction = page.extraction;
      if (typeof body.role === "string" && body.role.trim()) extraction.title = body.role.trim();
      if (typeof body.company === "string" && body.company.trim()) extraction.company = body.company.trim();
      if (typeof body.workMode === "string" && body.workMode.trim()) extraction.workMode = body.workMode;
      if (typeof body.salary === "string") extraction.salary = body.salary;
      if (typeof body.contact === "string") extraction.contact = body.contact;
    }
  } catch {
    return json({ error: "Could not parse the captured page" }, 422);
  }

  if (!extraction.jdText || extraction.jdText.length < 20) {
    return json({ error: "The captured job description is too short" }, 400);
  }

  try {
    const { job, duplicate, archived, archivedAt, archivedReason, previouslyArchived } =
      await createJobDetailed({
        url: extraction.url,
        title: extraction.title,
        company: extraction.company,
        jdText: extraction.jdText,
        workMode: extraction.workMode,
        salary: extraction.salary,
        contact: extraction.contact,
        deadline: extraction.deadline,
        payUsdMonth: extraction.payUsdMonth,
        tzGapHours: extraction.tzGapHours,
        hiresEthiopia: extraction.hiresEthiopia,
        contractType: extraction.contractType,
        location: extraction.location,
        locationCountry: extraction.locationCountry,
        locationScope: extraction.locationScope,
        offersRelocation: extraction.offersRelocation,
        seniority: extraction.seniority,
        needsReview: extraction.needsReview,
        source: extraction.source,
        extraction: extraction.extraction,
        notes: typeof body.notes === "string" ? body.notes : "",
        isDemo: body.isDemo === true,
        archive: extraction.archive,
        archiveReason: extraction.archiveReason,
      });

    // Keep the original response shape; new fields are additive.
    return json(
      {
        id: job.id,
        fitScore: job.fitScore,
        keywords: job.keywords,
        missing: job.missing,
        duplicate,
        needsReview: job.needsReview,
        title: job.title,
        company: job.company,
        isDemo: job.isDemo,
        workMode: job.workMode,
        salary: job.salary,
        contractType: job.contractType,
        payUsdMonth: job.payUsdMonth,
        location: job.location,
        seniority: job.seniority,
        tzGapHours: job.tzGapHours,
        hiresEthiopia: job.hiresEthiopia,
        locationCountry: job.locationCountry,
        locationScope: job.locationScope,
        offersRelocation: job.offersRelocation,
        contact: job.contact,
        notes: job.notes,
        source: job.source,
        warnings: extraction.extraction.warnings,
        inferred: extraction.extraction.inferred,
        createdAt: job.createdAt.toISOString(),
        deadline: job.deadline?.toISOString() ?? null,
        expired: extraction.expired,
        listing: extraction.listing,
        archived,
        archivedAt,
        archivedReason,
        previouslyArchived,
      },
      201,
      {
        "X-RateLimit-Remaining": String(limit.remaining),
        "X-RateLimit-Reset": String(Math.ceil(limit.resetAt / 1000)),
      },
    );
  } catch {
    return json({ error: "Could not save the job" }, 500);
  }
}
