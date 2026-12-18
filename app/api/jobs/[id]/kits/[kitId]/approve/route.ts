import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { KitError, approveAndApply } from "@/lib/tailor";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; kitId: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Approve one exact kit version. Approval snapshots the source blocks in the
 * kit analysis; later profile edits cannot change what was approved.
 * Optional body { markApplied, applicationUrl, applicationMethod,
 * applicationReference } also marks the job Applied in the same call.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const jobId = parseId(params.id);
  const kitId = parseId(params.kitId);
  if (!jobId || !kitId) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  let body: Record<string, unknown> = {};
  try {
    const raw = await req.text();
    if (raw.length > 64_000) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
    if (raw.trim()) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const markApplied = body.markApplied === true || body.mark_applied === true;
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      if (typeof body[key] === "string") return body[key] as string;
    }
    return undefined;
  };
  const applicationUrl = pick("applicationUrl", "application_url");
  const applicationMethod = pick("applicationMethod", "application_method");
  const applicationReference = pick("applicationReference", "application_reference");

  try {
    const job = await approveAndApply(jobId, kitId, {
      markApplied,
      ...(applicationUrl !== undefined ? { applicationUrl } : {}),
      ...(applicationMethod !== undefined ? { applicationMethod } : {}),
      ...(applicationReference !== undefined ? { applicationReference } : {}),
    });
    return NextResponse.json(job, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof KitError) {
      const status = /not found|does not belong/i.test(error.message) ? 404 : 422;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Approval failed." }, { status: 500 });
  }
}
