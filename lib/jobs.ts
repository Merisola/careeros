import { Prisma, type Job, type Kit } from "@prisma/client";
import { db, getProfile } from "./db";
import { addisDaysBetween } from "./dates";
import { dedupeKeyForUrl } from "./dedupe";
import { extractJob, type ClipperPayload, type ExtractionResult } from "./extract";
import { computeFitScore } from "./fit";
import { htmlTitle } from "./html";
import { isJobStatus } from "./statuses";
import { assertPublicUrl, safeFetchText } from "./ssrf";
import { computeProgress } from "./progress";
import { parseHuntSettings } from "./settings";
import { normalizeBlocks } from "./ui";

export type CreateJobInput = {
  url?: string;
  title: string;
  company: string;
  jdText: string;
  workMode?: string;
  salary?: string;
  contact?: string;
  deadline?: Date | null;
  payUsdMonth?: number | null;
  tzGapHours?: number | null;
  hiresEthiopia?: boolean | null;
  contractType?: string | null;
  location?: string;
  seniority?: string;
  notes?: string;
  needsReview?: boolean;
  source?: string;
  isDemo?: boolean;
  status?: string;
  appliedAt?: Date | null;
  extraction?: unknown;
};

export type CreateJobResult = { job: Job; duplicate: boolean };

export function profileTags(profile: { blocks: unknown; skills?: string[] }): string[] {
  const blocks = normalizeBlocks(profile.blocks);
  return [
    ...new Set([
      ...blocks.flatMap((block) => block.skills),
      ...(Array.isArray(profile.skills) ? profile.skills : []),
    ]),
  ].filter(Boolean);
}

// Reader API fallback for pages that block direct fetches. The user URL is
// validated first so it cannot be used to probe private networks.
export async function fetchReader(url: string): Promise<string | null> {
  try {
    await assertPublicUrl(url);
  } catch {
    return null;
  }
  try {
    const r = await fetch("https://r.jina.ai/" + url, {
      signal: AbortSignal.timeout(15_000),
      headers: { "user-agent": "CareerOS/1.0 (+job intake)" },
    });
    if (!r.ok) return null;
    const t = await r.text();
    return /authwall|sign in to linkedin/i.test(t.slice(0, 1500)) || t.length < 200
      ? null
      : t.slice(0, 30_000);
  } catch {
    return null;
  }
}

export async function fetchJobPage(
  rawUrl: string,
): Promise<{ payload: ClipperPayload; extraction: ExtractionResult } | null> {
  let safe: URL;
  try {
    safe = await assertPublicUrl(rawUrl);
  } catch {
    return null;
  }

  try {
    const page = await safeFetchText(safe.toString(), {
      timeoutMs: 15_000,
      maxBytes: 2_000_000,
    });
    const payload: ClipperPayload = {
      url: page.url,
      title: htmlTitle(page.text),
      html: page.text,
    };
    const extraction = await extractJob(payload);
    if (extraction.jdText.length >= 100 && extraction.title !== "Untitled role") {
      return { payload, extraction };
    }
  } catch {
    // Fall through to the reader API.
  }

  const text = await fetchReader(safe.toString());
  if (!text) return null;
  const payload: ClipperPayload = { url: safe.toString(), innerText: text };
  return { payload, extraction: await extractJob(payload) };
}

async function mergeIntoExisting(
  existing: Job,
  input: CreateJobInput,
  tags: string[],
): Promise<Job> {
  const jdText =
    input.jdText.length > existing.jdText.length ? input.jdText : existing.jdText;
  const fit = computeFitScore(jdText, tags);
  const extraction =
    existing.extraction ??
    (input.extraction !== undefined
      ? (input.extraction as Prisma.InputJsonValue)
      : undefined);

  return db.job.update({
    where: { id: existing.id },
    data: {
      title: !existing.title || existing.title === "Untitled role" ? input.title : existing.title,
      company: !existing.company || existing.company === "Unknown" ? input.company : existing.company,
      jdText,
      workMode:
        existing.workMode === "Remote (Preferred)" &&
        input.workMode &&
        input.workMode !== "Remote (Preferred)"
          ? input.workMode
          : existing.workMode,
      salary: existing.salary || input.salary || "",
      contact: existing.contact || input.contact || "",
      deadline: existing.deadline ?? input.deadline ?? null,
      payUsdMonth: existing.payUsdMonth ?? input.payUsdMonth ?? null,
      tzGapHours: existing.tzGapHours ?? input.tzGapHours ?? null,
      hiresEthiopia: existing.hiresEthiopia ?? input.hiresEthiopia ?? null,
      contractType: existing.contractType ?? input.contractType ?? null,
      location: existing.location || input.location || "",
      seniority: existing.seniority || input.seniority || "",
      notes: existing.notes || input.notes || "",
      needsReview: existing.needsReview || !!input.needsReview,
      source: existing.source || input.source || "",
      keywords: fit.keywords,
      missing: fit.missing,
      fitScore: fit.fitScore,
      ...(extraction !== undefined ? { extraction } : {}),
    },
  });
}

/**
 * Create a job, or merge into the existing row with the same normalised URL.
 * Demo rows use fake URLs so a real job can never be swallowed by sample data.
 */
export async function createJobDetailed(input: CreateJobInput): Promise<CreateJobResult> {
  const profile = await getProfile();
  const tags = profileTags(profile);
  const jdText = input.jdText.slice(0, 30_000);
  const fit = computeFitScore(jdText, tags);
  const status = isJobStatus(input.status) ? input.status : "Saved";
  const dedupeKey = dedupeKeyForUrl(input.url ?? "");

  if (dedupeKey) {
    const existing = await db.job.findUnique({ where: { dedupeKey } });
    if (existing) {
      return { job: await mergeIntoExisting(existing, input, tags), duplicate: true };
    }
  }

  const data: Prisma.JobCreateInput = {
    url: input.url?.trim() || "",
    title: input.title.trim() || "Untitled role",
    company: input.company.trim() || "Unknown",
    jdText,
    workMode: input.workMode?.trim() || "Remote (Preferred)",
    salary: input.salary?.trim() || "",
    contact: input.contact?.trim() || "",
    deadline: input.deadline ?? null,
    payUsdMonth: input.payUsdMonth ?? null,
    tzGapHours: input.tzGapHours ?? null,
    hiresEthiopia: input.hiresEthiopia ?? null,
    contractType: input.contractType ?? null,
    location: input.location?.trim() || "",
    seniority: input.seniority?.trim() || "",
    notes: input.notes?.trim() || "",
    needsReview: !!input.needsReview,
    source: input.source?.trim() || "",
    isDemo: !!input.isDemo,
    status,
    appliedAt: input.appliedAt ?? (status === "Applied" ? new Date() : null),
    keywords: fit.keywords,
    missing: fit.missing,
    fitScore: fit.fitScore,
    dedupeKey,
    ...(input.extraction !== undefined
      ? { extraction: input.extraction as Prisma.InputJsonValue }
      : {}),
  };

  try {
    return { job: await db.job.create({ data }), duplicate: false };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      dedupeKey
    ) {
      const existing = await db.job.findUnique({ where: { dedupeKey } });
      if (existing) {
        return { job: await mergeIntoExisting(existing, input, tags), duplicate: true };
      }
    }
    throw error;
  }
}

export async function createJob(input: CreateJobInput): Promise<Job> {
  return (await createJobDetailed(input)).job;
}

export type JobWithKits = Job & { kits: Kit[] };

export async function listJobs(
  options: { includeDemo?: boolean } = {},
): Promise<JobWithKits[]> {
  return db.job.findMany({
    where: options.includeDemo ? {} : { isDemo: false },
    orderBy: { createdAt: "desc" },
    include: { kits: { orderBy: { version: "desc" } } },
  });
}

export type PendingFollowUp = Job & { daysSinceApplied: number };

/** Day counts are Addis calendar days, not server UTC days. */
export async function pendingFollowUps(
  days = 5,
  now = new Date(),
): Promise<PendingFollowUp[]> {
  const jobs = await db.job.findMany({
    where: {
      isDemo: false,
      status: { in: ["Applied", "Follow-up"] },
      appliedAt: { not: null },
    },
    orderBy: { appliedAt: "asc" },
  });

  return jobs
    .map((job) => ({
      ...job,
      daysSinceApplied: addisDaysBetween(job.appliedAt as Date, now),
    }))
    .filter((job) => job.daysSinceApplied >= days);
}

export async function getProgress(now = new Date()) {
  const [profile, jobs] = await Promise.all([
    getProfile(),
    db.job.findMany({
      where: { isDemo: false },
      select: { status: true, appliedAt: true, isDemo: true },
    }),
  ]);

  const settings = parseHuntSettings(profile.settings);
  return computeProgress(jobs, settings.weeklyGoal, now);
}
