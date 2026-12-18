import { Prisma, type Job, type Kit } from "@prisma/client";
import { db, getProfile } from "./db";
import { addisDaysBetween, isDeadlineExpired } from "./dates";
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
  locationCountry?: string;
  locationScope?: string | null;
  offersRelocation?: boolean | null;
  seniority?: string;
  notes?: string;
  needsReview?: boolean;
  source?: string;
  isDemo?: boolean;
  status?: string;
  appliedAt?: Date | null;
  extraction?: unknown;
  /** Soft-archive immediately (search-results pages). */
  archive?: boolean;
  archiveReason?: string;
};

export type CreateJobResult = {
  job: Job;
  duplicate: boolean;
  /** True when this capture is hidden from the active pipeline. */
  archived: boolean;
  archivedAt: string | null;
  archivedReason: string;
  /** ISO timestamp when the row was already archived before this capture. */
  previouslyArchived: string | null;
};

const EXPIRED_REASON = "Expired listing";
const LISTING_REASON = "Search-results page";

function archiveDecision(input: CreateJobInput): {
  archive: boolean;
  reason: string;
  expired: boolean;
} {
  const expired = isDeadlineExpired(input.deadline ?? null);
  if (input.archive) {
    return {
      archive: true,
      reason: input.archiveReason?.trim() || LISTING_REASON,
      expired,
    };
  }
  if (expired) return { archive: true, reason: EXPIRED_REASON, expired };
  return { archive: false, reason: "", expired };
}

/**
 * Pick the deadline to keep on merge: refresh an expired (or missing) one when
 * the new capture carries a future deadline, otherwise keep the existing one.
 */
function pickDeadline(existing: Date | null, incoming: Date | null | undefined): Date | null {
  if (!incoming) return existing;
  if (!existing) return incoming;
  if (isDeadlineExpired(existing) && !isDeadlineExpired(incoming)) return incoming;
  return existing;
}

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
): Promise<CreateJobResult> {
  const jdText =
    input.jdText.length > existing.jdText.length ? input.jdText : existing.jdText;
  const fit = computeFitScore(jdText, tags);
  const extraction =
    existing.extraction ??
    (input.extraction !== undefined
      ? (input.extraction as Prisma.InputJsonValue)
      : undefined);

  const deadline = pickDeadline(existing.deadline, input.deadline);
  const decision = archiveDecision({ ...input, deadline });

  // Re-save interaction with archivedAt:
  // a live (future-dated) incoming deadline releases a previous archive;
  // otherwise an archived row stays archived and the caller is told it was
  // already archived (so it never becomes an invisible duplicate).
  const wasArchived = existing.archivedAt;
  const released = !!wasArchived && !!input.deadline && !isDeadlineExpired(input.deadline);
  let archiveData: { archivedAt: Date | null; archivedReason: string };
  if (released) {
    archiveData = { archivedAt: null, archivedReason: "" };
  } else if (wasArchived) {
    archiveData = { archivedAt: wasArchived, archivedReason: existing.archivedReason };
  } else if (decision.archive) {
    archiveData = { archivedAt: new Date(), archivedReason: decision.reason };
  } else {
    archiveData = { archivedAt: null, archivedReason: "" };
  }

  const stillArchived = archiveData.archivedAt !== null;
  const job = await db.job.update({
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
      deadline,
      payUsdMonth: existing.payUsdMonth ?? input.payUsdMonth ?? null,
      tzGapHours: existing.tzGapHours ?? input.tzGapHours ?? null,
      hiresEthiopia: existing.hiresEthiopia ?? input.hiresEthiopia ?? null,
      contractType: existing.contractType ?? input.contractType ?? null,
      location: existing.location || input.location || "",
      locationCountry: existing.locationCountry || input.locationCountry || "",
      locationScope: existing.locationScope ?? input.locationScope ?? null,
      offersRelocation: existing.offersRelocation ?? input.offersRelocation ?? null,
      seniority: existing.seniority || input.seniority || "",
      notes: existing.notes || input.notes || "",
      needsReview:
        existing.needsReview || !!input.needsReview || decision.expired || stillArchived,
      source: existing.source || input.source || "",
      ...archiveData,
      keywords: fit.keywords,
      missing: fit.missing,
      fitScore: fit.fitScore,
      ...(extraction !== undefined ? { extraction } : {}),
    } as Prisma.JobUpdateInput,
  });

  return {
    job,
    duplicate: true,
    archived: stillArchived,
    archivedAt: stillArchived ? (archiveData.archivedAt as Date).toISOString() : null,
    archivedReason: archiveData.archivedReason,
    previouslyArchived: !!wasArchived && !released ? wasArchived.toISOString() : null,
  };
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
  const decision = archiveDecision(input);

  if (dedupeKey) {
    const existing = await db.job.findUnique({ where: { dedupeKey } });
    if (existing) {
      return mergeIntoExisting(existing, input, tags);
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
    locationCountry: input.locationCountry?.trim() || "",
    locationScope: input.locationScope ?? null,
    offersRelocation: input.offersRelocation ?? null,
    seniority: input.seniority?.trim() || "",
    notes: input.notes?.trim() || "",
    needsReview: !!input.needsReview || decision.archive,
    source: input.source?.trim() || "",
    isDemo: !!input.isDemo,
    status,
    appliedAt: input.appliedAt ?? (status === "Applied" ? new Date() : null),
    archivedAt: decision.archive ? new Date() : null,
    archivedReason: decision.archive ? decision.reason : "",
    keywords: fit.keywords,
    missing: fit.missing,
    fitScore: fit.fitScore,
    dedupeKey,
    ...(input.extraction !== undefined
      ? { extraction: input.extraction as Prisma.InputJsonValue }
      : {}),
  };

  const result = (job: Job): CreateJobResult => ({
    job,
    duplicate: false,
    archived: decision.archive,
    archivedAt: decision.archive ? job.archivedAt?.toISOString() ?? null : null,
    archivedReason: decision.archive ? decision.reason : "",
    previouslyArchived: null,
  });

  try {
    return result(await db.job.create({ data }));
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002" &&
      dedupeKey
    ) {
      const existing = await db.job.findUnique({ where: { dedupeKey } });
      if (existing) {
        return mergeIntoExisting(existing, input, tags);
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
  options: { includeDemo?: boolean; includeArchived?: boolean } = {},
): Promise<JobWithKits[]> {
  return db.job.findMany({
    where: {
      ...(options.includeDemo ? {} : { isDemo: false }),
      ...(options.includeArchived ? {} : { archivedAt: null }),
    },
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
      archivedAt: null,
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
      where: { isDemo: false, archivedAt: null },
      select: { status: true, appliedAt: true, isDemo: true },
    }),
  ]);

  const settings = parseHuntSettings(profile.settings);
  return computeProgress(jobs, settings.weeklyGoal, now);
}
