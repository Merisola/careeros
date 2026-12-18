"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db, getProfile } from "@/lib/db";
import { clearDemoJobs, loadDemoJobs } from "@/lib/demo";
import { extractJob } from "@/lib/extract";
import { createJobDetailed, fetchJobPage } from "@/lib/jobs";
import { handleRpc } from "@/lib/mcp";
import { mergeHuntSettings } from "@/lib/settings";
import { parseSkillProfile, withHuntSettings, withSkillProfile } from "@/lib/skills";
import { isJobStatus } from "@/lib/statuses";
import {
  KitError,
  approveKitVersion,
  regenerateKitSection as regenerateKitSectionImpl,
  saveKitDraft,
  tailorJob,
  updateApplicationTracking,
} from "@/lib/tailor";
import type { TailorMeta } from "@/lib/tailor";
import { generateApiToken, normalizeScopes } from "@/lib/tokens";
import {
  normalizeBlocks,
  normalizePortfolio,
  toApiTokenUI,
  toJobUI,
  toProfileUI,
} from "@/lib/ui";
import type {
  ApiTokenUI,
  ExperienceBlock,
  GrowthStatus,
  JobUI,
  KitCv,
  KitSection,
  KitUI,
  PortfolioLink,
  ProfileUI,
  SkillProfile,
  VerificationStatus,
} from "@/lib/types";

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function loadProfileUI(): Promise<ProfileUI> {
  return toProfileUI(await getProfile());
}

async function loadJobUI(id: number): Promise<JobUI | null> {
  const job = await db.job.findUnique({
    where: { id },
    include: { kits: { orderBy: { version: "desc" } } },
  });
  if (!job) return null;
  return toJobUI(job, await loadProfileUI());
}

/** Refresh the whole workspace without a browser reload. */
export async function reloadWorkspace(): Promise<
  ActionResult<{ profile: ProfileUI; jobs: JobUI[]; fetchedAt: string }>
> {
  const profile = await loadProfileUI();
  const rows = await db.job.findMany({
    where: { isDemo: false },
    orderBy: { createdAt: "desc" },
    include: { kits: { orderBy: { version: "desc" } } },
  });
  return {
    ok: true,
    data: {
      profile,
      jobs: rows.map((job) => toJobUI(job, profile)),
      fetchedAt: new Date().toISOString(),
    },
  };
}

export async function ingestJob(input: {
  role: string;
  company: string;
  workMode: string;
  salary: string;
  url?: string;
  jdText: string;
}): Promise<ActionResult<JobUI>> {
  const jdText = (input.jdText ?? "").trim();
  if (jdText.length < 20) {
    return { ok: false, error: "Paste a job description first (at least a couple of sentences)." };
  }

  const { job } = await createJobDetailed({
    url: input.url?.trim() || undefined,
    title: input.role.trim() || "Untitled role",
    company: input.company.trim() || "Unknown",
    jdText,
    workMode: input.workMode || "Remote (Preferred)",
    salary: input.salary.trim(),
    needsReview: false,
    source: "manual",
  });

  revalidatePath("/");
  const profile = await loadProfileUI();
  return { ok: true, data: toJobUI({ ...job, kits: [] }, profile) };
}

export async function fetchJobFromUrl(
  rawUrl: string,
): Promise<
  | {
      ok: true;
      data: {
        url: string;
        jdText: string;
        title: string;
        company: string;
        needsReview: boolean;
      };
    }
  | { ok: false; error: string; authwall: boolean }
> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad protocol");
  } catch {
    return { ok: false, error: "Enter a valid http(s) job URL.", authwall: false };
  }

  const page = await fetchJobPage(parsed.toString());
  if (!page) {
    const authwall = /(^|\.)linkedin\.com$/i.test(parsed.hostname);
    return {
      ok: false,
      error: authwall
        ? "LinkedIn authwall detected — use the Anchor Tab clipper or paste the JD."
        : "Could not extract this page. Paste the JD instead.",
      authwall,
    };
  }

  return {
    ok: true,
    data: {
      url: page.payload.url || parsed.toString(),
      jdText: page.extraction.jdText,
      title: page.extraction.title,
      company: page.extraction.company,
      needsReview: page.extraction.needsReview,
    },
  };
}

export async function ingestCapturedTab(input: {
  url: string;
  pageTitle: string;
  innerText: string;
  company: string;
  workMode: string;
  salary: string;
  html?: string;
  jsonLd?: unknown;
}): Promise<ActionResult<JobUI>> {
  const innerText = (input.innerText ?? "").trim();
  if (!innerText && !input.html && input.jsonLd === undefined) {
    return { ok: false, error: "Captured document.body.innerText cannot be empty." };
  }

  const extraction = await extractJob({
    url: input.url.trim(),
    title: input.pageTitle,
    innerText,
    html: input.html,
    jsonLd: input.jsonLd,
    company: input.company.trim(),
    workMode: input.workMode,
    salary: input.salary,
  });

  if (extraction.jdText.length < 20) {
    return { ok: false, error: "The captured job description is too short." };
  }

  const { job } = await createJobDetailed({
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
    locationCountry: extraction.locationCountry,
    locationScope: extraction.locationScope,
    offersRelocation: extraction.offersRelocation,
    needsReview: extraction.needsReview,
    source: extraction.source,
    extraction: extraction.extraction,
  });

  revalidatePath("/");
  return { ok: true, data: toJobUI({ ...job, kits: [] }, await loadProfileUI()) };
}

export async function updateJobStatus(
  jobId: number,
  status: string,
  options: { allowWithoutKit?: boolean; appliedKitId?: number } = {},
): Promise<ActionResult<JobUI>> {
  if (!isJobStatus(status)) {
    return { ok: false, error: "Invalid status." };
  }

  try {
    const job = await updateApplicationTracking(jobId, {
      status,
      ...(status === "Applied"
        ? {
            allowWithoutKit: options.allowWithoutKit,
            ...(options.appliedKitId !== undefined ? { appliedKitId: options.appliedKitId } : {}),
          }
        : {}),
    });
    revalidatePath("/");
    return { ok: true, data: job };
  } catch (error) {
    if (error instanceof KitError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function updateJobDetails(
  jobId: number,
  patch: {
    contact?: string;
    deadline?: string | null;
    payUsdMonth?: number | null;
    tzGapHours?: number | null;
    hiresEthiopia?: boolean | null;
    contractType?: string | null;
    locationCountry?: string;
    locationScope?: string | null;
    offersRelocation?: boolean | null;
    notes?: string;
    needsReview?: boolean;
    salary?: string;
    workMode?: string;
    applicationUrl?: string;
    applicationReference?: string;
    applicationMethod?: string;
    appliedAt?: string | null;
    appliedKitId?: number | null;
    allowWithoutKit?: boolean;
  },
): Promise<ActionResult<JobUI>> {
  const data: Record<string, unknown> = {};

  for (const field of [
    "contact",
    "notes",
    "salary",
    "workMode",
    "locationCountry",
    "applicationUrl",
    "applicationReference",
    "applicationMethod",
  ] as const) {
    if (patch[field] !== undefined) data[field] = String(patch[field]).trim();
  }
  if (patch.needsReview !== undefined) data.needsReview = !!patch.needsReview;
  if (patch.appliedAt !== undefined) {
    if (patch.appliedAt === null || patch.appliedAt === "") data.appliedAt = null;
    else {
      const date = new Date(patch.appliedAt);
      if (!Number.isFinite(date.getTime())) return { ok: false, error: "Invalid applied date." };
      data.appliedAt = date;
    }
  }
  if (patch.appliedKitId !== undefined) data.appliedKitId = patch.appliedKitId;
  if (patch.payUsdMonth !== undefined) {
    if (patch.payUsdMonth !== null && (!Number.isInteger(patch.payUsdMonth) || patch.payUsdMonth < 0)) {
      return { ok: false, error: "Monthly pay must be a non-negative integer or blank." };
    }
    data.payUsdMonth = patch.payUsdMonth;
  }
  if (patch.tzGapHours !== undefined) {
    if (patch.tzGapHours !== null && (!Number.isInteger(patch.tzGapHours) || patch.tzGapHours < 0)) {
      return { ok: false, error: "Timezone gap must be a non-negative integer or blank." };
    }
    data.tzGapHours = patch.tzGapHours;
  }
  if (patch.hiresEthiopia !== undefined) data.hiresEthiopia = patch.hiresEthiopia;
  if (patch.contractType !== undefined) data.contractType = patch.contractType;
  if (patch.locationScope !== undefined) data.locationScope = patch.locationScope;
  if (patch.offersRelocation !== undefined) data.offersRelocation = patch.offersRelocation;
  if (patch.deadline !== undefined) {
    if (patch.deadline === null || patch.deadline === "") data.deadline = null;
    else {
      const date = new Date(patch.deadline);
      if (!Number.isFinite(date.getTime())) return { ok: false, error: "Invalid deadline." };
      data.deadline = date;
    }
  }

  if (Object.keys(data).length === 0 && patch.appliedKitId === undefined) {
    return { ok: false, error: "Nothing to update." };
  }

  const existing = await db.job.findUnique({ where: { id: jobId }, select: { id: true } });
  if (!existing) return { ok: false, error: "Job not found." };

  const appliedAt = data.appliedAt as Date | null | undefined;
  delete data.appliedAt;
  delete data.appliedKitId;

  if (Object.keys(data).length) {
    await db.job.update({
      where: { id: jobId },
      data: data as Prisma.JobUpdateInput,
    });
  }

  if (appliedAt !== undefined || patch.appliedKitId !== undefined) {
    try {
      await updateApplicationTracking(jobId, {
        ...(appliedAt !== undefined ? { appliedAt } : {}),
        ...(patch.appliedKitId !== undefined ? { appliedKitId: patch.appliedKitId } : {}),
        allowWithoutKit: patch.allowWithoutKit,
      });
    } catch (error) {
      if (error instanceof KitError) return { ok: false, error: error.message };
      throw error;
    }
  }

  revalidatePath("/");
  const job = await loadJobUI(jobId);
  return job ? { ok: true, data: job } : { ok: false, error: "Job not found." };
}

export async function saveProfile(input: {
  name: string;
  headline: string;
  contact: string;
  site: string;
  summary: string;
  education: string;
  workModePreference: string;
  targetCompensation: string;
  baseCv?: string;
  cvFormat?: string;
  skills?: string[];
}): Promise<ActionResult<ProfileUI>> {
  const current = await getProfile();
  const skills = Array.isArray(input.skills)
    ? [...new Set(input.skills.map((skill) => skill.trim()).filter(Boolean))]
    : current.skills;

  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: {
      name: input.name.trim() || "Your Name",
      headline: input.headline.trim(),
      contact: input.contact.trim(),
      site: input.site.trim(),
      summary: input.summary.trim(),
      education: input.education.trim(),
      workModePreference: input.workModePreference.trim() || "Remote (Preferred)",
      targetCompensation: input.targetCompensation.trim(),
      baseCv: input.baseCv !== undefined ? input.baseCv.trim() : current.baseCv,
      cvFormat: input.cvFormat !== undefined ? input.cvFormat.trim() : current.cvFormat,
      skills,
    },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

export async function saveHuntSettings(patch: unknown): Promise<ActionResult<ProfileUI>> {
  const current = await getProfile();
  const settings = withHuntSettings(current.settings, mergeHuntSettings(current.settings, patch));
  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: { settings: settings as Prisma.InputJsonValue },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

/**
 * Save the living skill profile (levels, evidence, adjacency, growth log)
 * inside the existing settings JSON so no database migration is needed.
 */
export async function saveSkillProfile(input: unknown): Promise<ActionResult<ProfileUI>> {
  const current = await getProfile();
  const skillProfile = parseSkillProfile(input);
  const skills = [
    ...new Set([
      ...skillProfile.skills.map((entry) => entry.skill),
      ...skillProfile.growth
        .filter((entry) => entry.status === "learned")
        .map((entry) => entry.skill),
    ]),
  ];
  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: {
      skills,
      settings: withSkillProfile(current.settings, skillProfile) as Prisma.InputJsonValue,
    },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

/**
 * Upsert one growth-log entry. Marking a skill "learned" also promotes it to
 * the verified skills list so the tailoring engine can use it as real evidence.
 */
export async function trackSkillGrowth(input: {
  skill: string;
  status: GrowthStatus;
  note?: string;
}): Promise<ActionResult<ProfileUI>> {
  const skill = (input.skill ?? "").trim();
  if (!skill) return { ok: false, error: "Enter a skill first." };
  if (!["learning", "ready-to-add", "learned"].includes(input.status)) {
    return { ok: false, error: "Invalid growth status." };
  }

  const current = await getProfile();
  const skillProfile = parseSkillProfile(current.settings);
  const key = skill.toLowerCase();
  const existing = skillProfile.growth.find((entry) => entry.skill.toLowerCase() === key);
  const entry = {
    skill,
    status: input.status,
    since: existing?.since ?? new Date().toISOString().slice(0, 10),
    ...(input.note !== undefined
      ? { note: input.note.trim() }
      : existing?.note
        ? { note: existing.note }
        : {}),
  };
  const growth = [
    ...skillProfile.growth.filter((item) => item.skill.toLowerCase() !== key),
    entry,
  ];
  const skills =
    input.status === "learned" && !current.skills.some((item) => item.toLowerCase() === key)
      ? [...current.skills, skill]
      : current.skills;

  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: {
      skills,
      settings: withSkillProfile(current.settings, { ...skillProfile, growth }) as Prisma.InputJsonValue,
    },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

export async function savePortfolioLinks(links: PortfolioLink[]): Promise<ActionResult<ProfileUI>> {
  const current = await getProfile();
  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: { portfolioLinks: normalizePortfolio(links) },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

export type ExperienceBlockInput = {
  id?: string;
  employer?: string;
  title: string;
  employmentType?: string;
  startDate?: string;
  endDate?: string | null;
  location?: string;
  summary?: string;
  bullets: string[] | string;
  skills?: string[] | string;
  source?: string;
  verification?: VerificationStatus;
};

function toSkillList(value: string[] | string | undefined): string[] {
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean);
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function toBulletList(value: string[] | string | undefined): string[] {
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean);
  return String(value ?? "")
    .split("\n")
    .map((item) => item.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
}

function blockFromInput(input: ExperienceBlockInput): ExperienceBlock | null {
  const title = (input.title ?? "").trim();
  const bullets = toBulletList(input.bullets);
  if (!title || !bullets.length) return null;

  const slug =
    `${input.employer ?? ""}-${title}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "role";
  const id = input.id?.trim() || `exp-${slug}-${Date.now().toString(36).slice(-4)}`;

  const blocks = normalizeBlocks([
    {
      id,
      employer: input.employer ?? "",
      title,
      employmentType: input.employmentType ?? "",
      startDate: input.startDate ?? "",
      endDate: input.endDate ? input.endDate : null,
      location: input.location ?? "",
      summary: input.summary ?? "",
      bullets,
      skills: toSkillList(input.skills),
      source: input.source ?? "manual",
      verification: input.verification ?? "needs-review",
    },
  ]);

  return blocks[0] ?? null;
}

/** Create a structured role, or update it in place when input.id exists. */
export async function saveExperienceBlock(
  input: ExperienceBlockInput,
): Promise<ActionResult<ProfileUI>> {
  const block = blockFromInput(input);
  if (!block) {
    return { ok: false, error: "Enter a job title and at least one achievement bullet." };
  }

  const current = await getProfile();
  const blocks = normalizeBlocks(current.blocks);
  const index = blocks.findIndex((item) => item.id === block.id);
  const next = index >= 0 ? blocks.map((item) => (item.id === block.id ? block : item)) : [block, ...blocks];

  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: { blocks: next as unknown as Prisma.InputJsonValue },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

export async function addProfileBlock(
  input: ExperienceBlockInput,
): Promise<ActionResult<ProfileUI>> {
  return saveExperienceBlock(input);
}

export async function deleteProfileBlock(id: string): Promise<ActionResult<ProfileUI>> {
  const current = await getProfile();
  const blocks = normalizeBlocks(current.blocks).filter((block) => block.id !== id);
  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: { blocks },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

export async function saveProfileJson(json: string): Promise<ActionResult<ProfileUI>> {
  let parsed: any;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: "That is not valid JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "JSON root must be an object." };
  }

  const blockSource = parsed.experienceBlocks ?? parsed.blocks;
  if (blockSource !== undefined && !Array.isArray(blockSource)) {
    return { ok: false, error: "experienceBlocks must be an array." };
  }
  if (parsed.portfolioLinks !== undefined && !Array.isArray(parsed.portfolioLinks)) {
    return { ok: false, error: "portfolioLinks must be an array." };
  }

  const current = await getProfile();
  const skillProfile =
    parsed.skillProfile !== undefined ? parseSkillProfile(parsed.skillProfile) : null;
  const updated = await db.profile.update({
    where: { handle: current.handle },
    data: {
      name:
        typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : current.name,
      headline:
        typeof parsed.headline === "string" ? parsed.headline.trim() : current.headline,
      contact: typeof parsed.contact === "string" ? parsed.contact.trim() : current.contact,
      site: typeof parsed.site === "string" ? parsed.site.trim() : current.site,
      summary: typeof parsed.summary === "string" ? parsed.summary.trim() : current.summary,
      education:
        typeof parsed.education === "string" ? parsed.education.trim() : current.education,
      workModePreference:
        typeof parsed.workModePreference === "string"
          ? parsed.workModePreference.trim()
          : current.workModePreference,
      targetCompensation:
        typeof parsed.targetCompensation === "string"
          ? parsed.targetCompensation.trim()
          : current.targetCompensation,
      baseCv: typeof parsed.baseCv === "string" ? parsed.baseCv.trim() : current.baseCv,
      cvFormat: typeof parsed.cvFormat === "string" ? parsed.cvFormat.trim() : current.cvFormat,
      skills: Array.isArray(parsed.skills)
        ? parsed.skills.filter((skill: unknown): skill is string => typeof skill === "string")
        : current.skills,
      ...(blockSource !== undefined ? { blocks: normalizeBlocks(blockSource) } : {}),
      ...(parsed.portfolioLinks !== undefined
        ? { portfolioLinks: normalizePortfolio(parsed.portfolioLinks) }
        : {}),
      ...(skillProfile
        ? { settings: withSkillProfile(current.settings, skillProfile) as Prisma.InputJsonValue }
        : {}),
    },
  });

  revalidatePath("/");
  return { ok: true, data: toProfileUI(updated) };
}

export async function saveKitEdits(
  jobId: number,
  edits: {
    coverLetter?: string;
    portfolioAngle?: string;
    dm?: string;
    followUp5?: string;
    followUp12?: string;
    cv?: KitCv;
  },
  kitId?: number,
): Promise<ActionResult<JobUI>> {
  try {
    const { job } = await saveKitDraft(jobId, edits, { kitId });
    revalidatePath("/");
    return { ok: true, data: job };
  } catch (error) {
    if (error instanceof KitError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function regenerateKitSection(
  jobId: number,
  kitId: number,
  section: KitSection,
  blockId?: string,
): Promise<ActionResult<{ section: KitSection; cv?: KitCv; text?: string }>> {
  try {
    const result = await regenerateKitSectionImpl(jobId, kitId, section, blockId);
    return { ok: true, data: result };
  } catch (error) {
    if (error instanceof KitError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function tailorJobKit(
  jobId: number,
  mode: "ai" | "draft" = "ai",
): Promise<ActionResult<{ job: JobUI; kit: KitUI; meta: TailorMeta }>> {
  try {
    const result = await tailorJob(jobId, { mode });
    revalidatePath("/");
    return { ok: true, data: result };
  } catch (error) {
    if (error instanceof KitError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function approveKit(
  jobId: number,
  kitId: number,
): Promise<ActionResult<JobUI>> {
  try {
    const job = await approveKitVersion(jobId, kitId);
    revalidatePath("/");
    return { ok: true, data: job };
  } catch (error) {
    if (error instanceof KitError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function updateJobApplication(
  jobId: number,
  input: {
    status?: string;
    appliedAt?: string | null;
    applicationUrl?: string;
    applicationReference?: string;
    applicationMethod?: string;
    appliedKitId?: number | null;
    allowWithoutKit?: boolean;
  },
): Promise<ActionResult<JobUI>> {
  if (input.status !== undefined && !isJobStatus(input.status)) {
    return { ok: false, error: "Invalid status." };
  }

  let appliedAt: Date | null | undefined;
  if (input.appliedAt !== undefined) {
    if (input.appliedAt === null || input.appliedAt === "") appliedAt = null;
    else {
      const date = new Date(input.appliedAt);
      if (!Number.isFinite(date.getTime())) return { ok: false, error: "Invalid applied date." };
      appliedAt = date;
    }
  }

  try {
    const job = await updateApplicationTracking(jobId, {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(appliedAt !== undefined ? { appliedAt } : {}),
      ...(input.applicationUrl !== undefined ? { applicationUrl: input.applicationUrl } : {}),
      ...(input.applicationReference !== undefined
        ? { applicationReference: input.applicationReference }
        : {}),
      ...(input.applicationMethod !== undefined
        ? { applicationMethod: input.applicationMethod }
        : {}),
      ...(input.appliedKitId !== undefined ? { appliedKitId: input.appliedKitId } : {}),
      ...(input.allowWithoutKit !== undefined ? { allowWithoutKit: input.allowWithoutKit } : {}),
    });
    revalidatePath("/");
    return { ok: true, data: job };
  } catch (error) {
    if (error instanceof KitError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function invokeMcp(
  request: string,
): Promise<
  { ok: true; data: { response: unknown; ms: number } } | { ok: false; error: string }
> {
  let message: any;
  try {
    message = JSON.parse(request);
  } catch {
    return { ok: false, error: "Request is not valid JSON." };
  }

  const started = Date.now();
  try {
    const result = await handleRpc(message);
    return {
      ok: true,
      data: { response: result ? result.body : null, ms: Date.now() - started },
    };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? "MCP call failed." };
  }
}

export async function listApiTokens(): Promise<ActionResult<ApiTokenUI[]>> {
  const tokens = await db.apiToken.findMany({ orderBy: { createdAt: "desc" } });
  return { ok: true, data: tokens.map(toApiTokenUI) };
}

export async function createApiToken(input: {
  name: string;
  scopes: string[];
}): Promise<ActionResult<{ token: string; record: ApiTokenUI }>> {
  const name = input.name.trim() || "Untitled token";
  const scopes = normalizeScopes(input.scopes);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const generated = generateApiToken();
    try {
      const token = await db.apiToken.create({
        data: {
          name,
          prefix: generated.prefix,
          tokenHash: generated.tokenHash,
          scopes,
        },
      });
      revalidatePath("/");
      return { ok: true, data: { token: generated.raw, record: toApiTokenUI(token) } };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        continue;
      }
      return { ok: false, error: "Could not create the token." };
    }
  }

  return { ok: false, error: "Could not generate a unique token. Try again." };
}

export async function revokeApiToken(id: number): Promise<ActionResult<ApiTokenUI>> {
  const existing = await db.apiToken.findUnique({ where: { id } });
  if (!existing) return { ok: false, error: "Token not found." };
  const token = await db.apiToken.update({
    where: { id },
    data: { revokedAt: existing.revokedAt ?? new Date() },
  });
  revalidatePath("/");
  return { ok: true, data: toApiTokenUI(token) };
}

export async function getIntakeSnippet(
  kind: "bookmarklet" | "anchor",
): Promise<{ ok: true; data: string } | { ok: false; error: string }> {
  const h = headers();
  const host = h.get("host") ?? "careeros-rose-iota.vercel.app";
  const proto =
    h.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const origin = `${proto}://${host}`;
  // The raw token is never embedded here. The token manager is the only place
  // a token is shown, exactly once. Paste it into the client config yourself.
  const tokenPlaceholder = "__PASTE_TOKEN_FROM_TOKEN_MANAGER__";

  if (kind === "anchor") {
    return {
      ok: true,
      data: `// Anchor Tab action -> POST ${origin}/api/jobs/intake
async function captureActiveTab(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => ({
      url: location.href,
      title: document.title,
      innerText: document.body.innerText.slice(0, 30000),
      jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')]
        .map((node) => node.textContent)
        .filter(Boolean)
        .slice(0, 10),
    }),
  });
  const res = await fetch("${origin}/api/jobs/intake", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer ${tokenPlaceholder}",
    },
    body: JSON.stringify(result),
  });
  return res.json();
}`,
    };
  }

  return {
    ok: true,
    data: `javascript:(async()=>{try{const j=[...document.querySelectorAll('script[type="application/ld+json"]')].map(s=>s.textContent).filter(Boolean).slice(0,10);const t=document.body.innerText.slice(0,30000);const r=await fetch('${origin}/api/jobs/intake',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer ${tokenPlaceholder}'},body:JSON.stringify({url:location.href,title:document.title,innerText:t,jsonLd:j})});const d=await r.json();alert(r.ok?'Saved to CareerOS! Fit: '+(d.fitScore??'-'):'CareerOS error: '+(d.error||r.status))}catch(e){alert('CareerOS save failed: '+e.message)}})();`,
  };
}

/**
 * Sample data is opt-in only. Rows are marked isDemo and are excluded from
 * progress, follow-ups, "Up next", pipeline counts and every MCP tool.
 */
export async function loadSampleData(): Promise<ActionResult<JobUI[]>> {
  const { jobs } = await loadDemoJobs();
  revalidatePath("/");
  const profile = await loadProfileUI();
  return {
    ok: true,
    data: jobs.map((job) => toJobUI(job, profile)),
  };
}

export async function clearSampleData(): Promise<ActionResult<{ removed: number }>> {
  const removed = await clearDemoJobs();
  revalidatePath("/");
  return { ok: true, data: { removed } };
}
