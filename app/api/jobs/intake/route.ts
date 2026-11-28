import { NextRequest, NextResponse } from "next/server";
import { clientIp, requireApiAuth } from "@/lib/auth";
import { extractJob } from "@/lib/extract";
import { readJsonBody } from "@/lib/http";
import { createJobDetailed } from "@/lib/jobs";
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
  const innerText = typeof body.innerText === "string" ? body.innerText : "";
  const html = typeof body.html === "string" ? body.html : "";
  const jsonLd = body.jsonLd;
  if (!innerText.trim() && !html.trim() && jsonLd === undefined) {
    return json({ error: "innerText, html, or jsonLd is required" }, 400);
  }

  let extraction;
  try {
    extraction = await extractJob({
      url: typeof body.url === "string" ? body.url : "",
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
  } catch {
    return json({ error: "Could not parse the captured page" }, 422);
  }

  if (!extraction.jdText || extraction.jdText.length < 20) {
    return json({ error: "The captured job description is too short" }, 400);
  }

  try {
    const { job, duplicate } = await createJobDetailed({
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
      needsReview: extraction.needsReview,
      source: extraction.source,
      extraction: extraction.extraction,
      notes: typeof body.notes === "string" ? body.notes : "",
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
