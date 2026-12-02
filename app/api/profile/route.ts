import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { db, getProfile } from "@/lib/db";
import { readJsonBody } from "@/lib/http";
import { mergeHuntSettings } from "@/lib/settings";
import { parseSkillProfile, withHuntSettings, withSkillProfile } from "@/lib/skills";
import { normalizeJobSites } from "@/lib/sites";
import { normalizeBlocks, normalizePortfolio, toProfileUI } from "@/lib/ui";

export const dynamic = "force-dynamic";

/**
 * REST access to the master profile so the vanilla-JS Career Brain UI can
 * load/save identity, structured experience blocks, portfolio links, skills,
 * goal and dealbreakers without the React server actions.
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

  const stringFields = [
    "name",
    "headline",
    "contact",
    "site",
    "summary",
    "education",
    "workModePreference",
    "targetCompensation",
    "baseCv",
    "cvFormat",
  ] as const;
  for (const field of stringFields) {
    if (typeof body[field] === "string") {
      data[field] = field === "name" ? body[field].trim() || "Your Name" : body[field].trim();
    }
  }

  if (Array.isArray(body.skills)) {
    data.skills = [
      ...new Set(
        body.skills
          .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          .map((s) => s.trim()),
      ),
    ];
  }

  const blockSource = body.experienceBlocks ?? body.blocks;
  if (blockSource !== undefined) {
    if (!Array.isArray(blockSource)) {
      return NextResponse.json({ error: "experienceBlocks must be an array" }, { status: 400 });
    }
    const blocks = normalizeBlocks(blockSource);
    if (blocks.length !== blockSource.length) {
      return NextResponse.json(
        { error: "Every experience block needs a title and at least one bullet." },
        { status: 400 },
      );
    }
    data.blocks = blocks;
  }

  if (body.portfolioLinks !== undefined) {
    if (!Array.isArray(body.portfolioLinks)) {
      return NextResponse.json({ error: "portfolioLinks must be an array" }, { status: 400 });
    }
    data.portfolioLinks = normalizePortfolio(body.portfolioLinks);
  }

  // jobSites is a full-list replace. Saving it is the only thing that flips
  // jobSitesCustomized — an unrelated profile PUT must never touch the flag.
  if (body.jobSites !== undefined) {
    if (!Array.isArray(body.jobSites)) {
      return NextResponse.json({ error: "jobSites must be an array" }, { status: 400 });
    }
    data.jobSites = normalizeJobSites(body.jobSites);
    data.jobSitesCustomized = true;
  }

  const settingsHasSkillProfile =
    !!body.settings &&
    typeof body.settings === "object" &&
    !Array.isArray(body.settings) &&
    "skillProfile" in (body.settings as Record<string, unknown>);
  const skillProfile =
    body.skillProfile !== undefined
      ? parseSkillProfile(body.skillProfile)
      : settingsHasSkillProfile
        ? parseSkillProfile(body.settings)
        : null;

  if (body.settings !== undefined) {
    // Hunt settings and the skill profile share the settings JSON; merging must
    // not drop whichever one this request does not mention.
    const merged = withHuntSettings(current.settings, mergeHuntSettings(current.settings, body.settings));
    data.settings = skillProfile ? withSkillProfile(merged, skillProfile) : merged;
  } else if (skillProfile) {
    data.settings = withSkillProfile(current.settings, skillProfile);
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "no fields to update" }, { status: 400 });
  }

  const updated = await db.profile.update({ where: { handle: current.handle }, data });
  return NextResponse.json(toProfileUI(updated), {
    headers: { "Cache-Control": "no-store" },
  });
}
