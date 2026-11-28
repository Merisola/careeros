import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db, getProfile } from "@/lib/db";
import { readJsonBody } from "@/lib/http";
import { mergeHuntSettings } from "@/lib/settings";
import { toProfileUI } from "@/lib/ui";

export const dynamic = "force-dynamic";

/**
 * REST access to the master profile so the vanilla-JS Career Brain UI can
 * load/save name, base CV, format, skills, goal and dealbreakers without the
 * React server actions.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiAuth(req, "jobs:read");
  if (!auth.ok) return auth.response;
  return NextResponse.json(toProfileUI(await getProfile()), {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireApiAuth(req, "jobs:write");
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody(req, 512_000);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = (parsed.data ?? {}) as Record<string, unknown>;

  const current = await getProfile();
  const data: Record<string, unknown> = {};

  if (typeof body.name === "string") data.name = body.name.trim() || "Your Name";
  if (typeof body.baseCv === "string") data.baseCv = body.baseCv;
  if (typeof body.cvFormat === "string") data.cvFormat = body.cvFormat;
  if (Array.isArray(body.skills)) {
    data.skills = [
      ...new Set(
        body.skills
          .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          .map((s) => s.trim().toLowerCase()),
      ),
    ];
  }
  if (body.settings !== undefined) {
    data.settings = mergeHuntSettings(current.settings, body.settings);
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "no fields to update" }, { status: 400 });
  }

  const updated = await db.profile.update({ where: { handle: current.handle }, data });
  return NextResponse.json(toProfileUI(updated), {
    headers: { "Cache-Control": "no-store" },
  });
}
