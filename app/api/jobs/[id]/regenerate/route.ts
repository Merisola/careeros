import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { readJsonBody } from "@/lib/http";
import { KitError, regenerateKitSection } from "@/lib/tailor";
import type { KitSection } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

const SECTIONS: KitSection[] = [
  "cv",
  "headline",
  "summary",
  "skills",
  "block",
  "letter",
  "portfolio",
  "dm",
  "followUp5",
  "followUp12",
];

function parseId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Regenerate a single kit section without saving. Returns fresh content for
 * the studio to show for review before the user saves it as a new draft.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const id = parseId(params.id);
  if (!id) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const parsed = await readJsonBody(req, 8_000);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = (parsed.data ?? {}) as Record<string, unknown>;

  const kitId = typeof body.kitId === "number" ? body.kitId : NaN;
  const section = body.section as KitSection;
  const blockId = typeof body.blockId === "string" ? body.blockId : undefined;
  if (!Number.isInteger(kitId) || !SECTIONS.includes(section)) {
    return NextResponse.json({ error: "kitId and a valid section are required" }, { status: 400 });
  }

  try {
    const result = await regenerateKitSection(id, kitId, section, blockId);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof KitError) {
      const status = /not found|does not belong/i.test(error.message) ? 404 : 422;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: "Regeneration failed." }, { status: 500 });
  }
}
