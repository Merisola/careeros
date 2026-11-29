import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { KitError, approveKitVersion } from "@/lib/tailor";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; kitId: string } };

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Approve one exact kit version. Approval snapshots the source blocks in the
 * kit analysis; later profile edits cannot change what was approved.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const jobId = parseId(params.id);
  const kitId = parseId(params.kitId);
  if (!jobId || !kitId) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  try {
    const job = await approveKitVersion(jobId, kitId);
    return NextResponse.json(job, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof KitError) {
      const status = /not found|does not belong/i.test(error.message) ? 404 : 422;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Approval failed." }, { status: 500 });
  }
}
