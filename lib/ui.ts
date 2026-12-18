import type { ApiToken, Job, Kit, Profile } from "@prisma/client";
import { addisDaysBetween, isDeadlineExpired } from "./dates";
import { evaluateFit } from "./fit";
import { LOCATION_SCOPES, type LocationScope } from "./eligibility";
import { parseHuntSettings } from "./settings";
import { classifyJobSkills, parseSkillProfile } from "./skills";
import { resolveJobSites } from "./sites";
import type {
  ApiTokenUI,
  ExperienceBlock,
  JobUI,
  KitAnalysis,
  KitCv,
  KitCvBlock,
  KitTextChange,
  KitUI,
  MaterializedCv,
  PortfolioLink,
  ProfileUI,
  SkillMatch,
  VerificationStatus,
} from "./types";

const asString = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

const normalizeLocationScope = (v: string | null | undefined): LocationScope | null =>
  v && (LOCATION_SCOPES as readonly string[]).includes(v) ? (v as LocationScope) : null;
const asStringArray = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];

const VERIFICATION: VerificationStatus[] = ["verified", "needs-review", "unverified"];

function normalizeVerification(v: unknown): VerificationStatus {
  return VERIFICATION.includes(v as VerificationStatus) ? (v as VerificationStatus) : "needs-review";
}

export function normalizeBlocks(v: unknown): ExperienceBlock[] {
  if (!Array.isArray(v)) return [];
  const blocks = v.flatMap((raw, i) => {
    if (!raw || typeof raw !== "object") return [];
    const b = raw as Record<string, unknown>;
    const bullets = asStringArray(b.bullets);
    if (!bullets.length) return [];

    const startDate = asString(b.startDate);
    const endDate = b.endDate === null ? null : asString(b.endDate);
    const period = asString(b.period);

    return [
      {
        id: asString(b.id) || `exp-${i + 1}`,
        employer: asString(b.employer) || asString(b.org),
        title: asString(b.title) || asString(b.role, "Role"),
        employmentType: asString(b.employmentType),
        startDate,
        endDate,
        location: asString(b.location),
        summary: asString(b.summary),
        bullets,
        skills: asStringArray(b.skills).length ? asStringArray(b.skills) : asStringArray(b.tags),
        source: asString(b.source),
        verification: normalizeVerification(b.verification),
        ...(period ? { period } : {}),
      },
    ];
  });
  return mergeDuplicateBlocks(blocks);
}

export function formatBlockPeriod(block: ExperienceBlock): string {
  if (block.startDate || block.endDate) {
    const end = block.endDate === null ? "Present" : block.endDate;
    return [block.startDate, end].filter(Boolean).join(" – ");
  }
  return block.period ?? "";
}

const VERIFICATION_RANK: Record<VerificationStatus, number> = {
  verified: 2,
  "needs-review": 1,
  unverified: 0,
};

function bestVerification(a: VerificationStatus, b: VerificationStatus): VerificationStatus {
  return VERIFICATION_RANK[a] >= VERIFICATION_RANK[b] ? a : b;
}

/**
 * Collapse duplicate positions (same employer + title) into a single employment
 * record. The first block keeps its id and bullet order (so existing kit src
 * references stay valid); later duplicates' achievements are appended and their
 * original ids are preserved in `mergedFrom`. Dates are widened to the full
 * span, skills are unioned, and the strongest verification status wins.
 */
export function mergeDuplicateBlocks(blocks: ExperienceBlock[]): ExperienceBlock[] {
  const byKey = new Map<string, ExperienceBlock[]>();
  for (const block of blocks) {
    const key = `${block.employer.trim().toLowerCase()}\u0000${block.title.trim().toLowerCase()}`;
    const group = byKey.get(key);
    if (group) group.push(block);
    else byKey.set(key, [block]);
  }

  const merged: ExperienceBlock[] = [];
  for (const group of byKey.values()) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }

    const base = group[0];
    const extras = group.slice(1);

    const bullets = [...base.bullets];
    for (const extra of extras) {
      for (const bullet of extra.bullets) {
        if (!bullets.includes(bullet)) bullets.push(bullet);
      }
    }

    const skills = [...base.skills];
    for (const extra of extras) {
      for (const skill of extra.skills) {
        if (!skills.some((s) => s.toLowerCase() === skill.toLowerCase())) skills.push(skill);
      }
    }

    const startDates = [base.startDate, ...extras.map((e) => e.startDate)].filter(Boolean).sort();
    const startDate = startDates[0] ?? base.startDate;

    let endDate = base.endDate;
    const hasOpenEnd = [base, ...extras].some((e) => e.endDate === null || e.endDate === "");
    if (hasOpenEnd) {
      endDate = null;
    } else {
      const ends = [base, ...extras].map((e) => e.endDate ?? "").filter(Boolean).sort();
      endDate = ends[ends.length - 1] ?? base.endDate;
    }

    let verification = base.verification;
    for (const extra of extras) verification = bestVerification(verification, extra.verification);

    const sources = [base.source, ...extras.map((e) => e.source)].filter(Boolean);
    const mergedFrom = extras.map((e) => e.id);

    merged.push({
      ...base,
      bullets,
      skills,
      startDate,
      endDate,
      employmentType: base.employmentType || extras.find((e) => e.employmentType)?.employmentType || "",
      location: base.location || extras.find((e) => e.location)?.location || "",
      summary: base.summary || extras.find((e) => e.summary)?.summary || "",
      source: [...new Set(sources)].join(", "),
      verification,
      mergedFrom,
    });
  }

  return merged;
}

/**
 * Resolve a KitCv (which references blocks by id) into a fully-structured CV
 * with headings, periods and bullet text inline. This is the data layer's job;
 * the PDF renderer only presents the result.
 */
export function materializeCv(cv: KitCv, blocks: ExperienceBlock[]): MaterializedCv {
  return {
    name: cv.name,
    contact: cv.contact,
    site: cv.site,
    education: cv.education,
    headline: cv.headline,
    summary: cv.summary,
    skills: cv.skills,
    sectionOrder: cv.sectionOrder,
    blocks: cv.blocks.flatMap((cvBlock) => {
      const block = blocks.find((item) => item.id === cvBlock.blockId);
      if (!block) return [];
      return [
        {
          title: block.title,
          employer: block.employer,
          period: formatBlockPeriod(block),
          location: block.location,
          summary: block.summary,
          bullets: cvBlock.bullets.map((bullet) => bullet.text),
        },
      ];
    }),
  };
}

export function normalizePortfolio(v: unknown): PortfolioLink[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((raw, i) => {
    if (!raw || typeof raw !== "object") return [];
    const p = raw as Record<string, unknown>;
    const title = asString(p.title);
    if (!title) return [];
    return [
      {
        id: asString(p.id) || `port-${i + 1}`,
        title,
        url: asString(p.url),
        stack: asStringArray(p.stack),
        pitch: asString(p.pitch),
      },
    ];
  });
}

export function normalizeCv(v: unknown): KitCv {
  const raw = (v ?? {}) as Record<string, unknown>;
  const blocks: KitCvBlock[] = Array.isArray(raw.blocks)
    ? raw.blocks.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const b = entry as Record<string, unknown>;
        const blockId = asString(b.blockId);
        if (!blockId) return [];
        const bullets = Array.isArray(b.bullets)
          ? b.bullets.flatMap((x) => {
              if (!x || typeof x !== "object") return [];
              const bullet = x as Record<string, unknown>;
              const text = asString(bullet.text);
              if (!text) return [];
              return [{ text, src: typeof bullet.src === "number" ? bullet.src : -1 }];
            })
          : [];
        return [{ blockId, bullets }];
      })
    : [];

  return {
    name: asString(raw.name) || undefined,
    contact: asString(raw.contact) || undefined,
    site: asString(raw.site) || undefined,
    education: asString(raw.education) || undefined,
    headline: asString(raw.headline) || undefined,
    summary: asString(raw.summary) || undefined,
    skills: asStringArray(raw.skills),
    sectionOrder: asStringArray(raw.sectionOrder),
    blocks,
  };
}

function normalizeChanges(value: unknown): KitTextChange[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const before = asString(item.before);
    const after = asString(item.after);
    if (!before && !after) return [];
    const kind = (["headline", "summary", "skills", "bullet"] as const).includes(
      item.kind as KitTextChange["kind"],
    )
      ? (item.kind as KitTextChange["kind"])
      : "bullet";
    return [
      {
        id: asString(item.id) || `change-${index + 1}`,
        kind,
        label: asString(item.label),
        before,
        after,
        reasons: asStringArray(item.reasons),
      },
    ];
  });
}

function normalizeSkillMatches(value: unknown): SkillMatch[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const skill = asString(item.skill);
    if (!skill) return [];
    const kind =
      item.kind === "matched" || item.kind === "adjacent" || item.kind === "gap"
        ? item.kind
        : "gap";
    const effort =
      item.effort === "none" ||
      item.effort === "quick" ||
      item.effort === "moderate" ||
      item.effort === "stretch"
        ? item.effort
        : "stretch";
    return [
      {
        skill,
        kind,
        related: asStringArray(item.related),
        effort,
        learnable: item.learnable === true,
        reason: asString(item.reason),
      },
    ];
  });
}

export function normalizeAnalysis(v: unknown): KitAnalysis {
  const raw = (v ?? {}) as Record<string, unknown>;
  const reasons = (value: unknown) =>
    Array.isArray(value)
      ? value.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const item = entry as Record<string, unknown>;
          const blockId = asString(item.blockId);
          if (!blockId) return [];
          return [
            {
              blockId,
              employer: asString(item.employer),
              title: asString(item.title),
              reason: asString(item.reason),
            },
          ];
        })
      : [];

  const sources = Array.isArray(raw.sources)
    ? raw.sources.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const item = entry as Record<string, unknown>;
        const blockId = asString(item.blockId);
        const src = typeof item.src === "number" ? item.src : -1;
        if (!blockId) return [];
        return [
          {
            blockId,
            src,
            text: asString(item.text),
            sourceText: asString(item.sourceText),
            employer: asString(item.employer),
            title: asString(item.title),
            period: asString(item.period),
            verification: normalizeVerification(item.verification),
          },
        ];
      })
    : [];

  const factLockRaw = (raw.factLock ?? {}) as Record<string, unknown>;
  const inheritedRaw =
    raw.inheritedFrom && typeof raw.inheritedFrom === "object"
      ? (raw.inheritedFrom as Record<string, unknown>)
      : null;
  const inheritedFrom =
    inheritedRaw && typeof inheritedRaw.kitId === "number" && typeof inheritedRaw.version === "number"
      ? {
          kitId: inheritedRaw.kitId,
          version: inheritedRaw.version,
          status: (inheritedRaw.status === "Approved" ? "Approved" : "Draft") as
            | "Approved"
            | "Draft",
        }
      : undefined;
  const diff = Array.isArray(raw.diff)
    ? raw.diff.flatMap((entry) => {
        if (!entry || typeof entry !== "object") return [];
        const item = entry as Record<string, unknown>;
        const field = asString(item.field);
        if (!field) return [];
        return [{ field, before: asString(item.before), after: asString(item.after) }];
      })
    : undefined;

  return {
    generatedAt: asString(raw.generatedAt) || undefined,
    generationMode: asString(raw.generationMode) || undefined,
    matchedSkills: asStringArray(raw.matchedSkills),
    missingQualifications: asStringArray(raw.missingQualifications),
    selectedBlocks: reasons(raw.selectedBlocks),
    omittedBlocks: reasons(raw.omittedBlocks),
    sources,
    warnings: asStringArray(raw.warnings),
    factLock: {
      passed: factLockRaw.passed === true,
      retries: typeof factLockRaw.retries === "number" ? factLockRaw.retries : 0,
      verifier: asString(factLockRaw.verifier, "none"),
    },
    sourceBlocks: normalizeBlocks(raw.sourceBlocks),
    profileUpdatedAt: asString(raw.profileUpdatedAt) || undefined,
    approvedSnapshotAt: asString(raw.approvedSnapshotAt) || undefined,
    inheritedFrom,
    diff,
    changes: normalizeChanges(raw.changes),
    skillMatches: normalizeSkillMatches(raw.skillMatches),
    tailoredFitScore: typeof raw.tailoredFitScore === "number" ? raw.tailoredFitScore : null,
  };
}

export function toProfileUI(p: Profile): ProfileUI {
  return {
    handle: p.handle,
    name: p.name,
    headline: p.headline,
    contact: p.contact,
    site: p.site,
    summary: p.summary,
    education: p.education,
    workModePreference: p.workModePreference,
    targetCompensation: p.targetCompensation,
    portfolioLinks: normalizePortfolio(p.portfolioLinks),
    jobSites: resolveJobSites(p.jobSites, p.jobSitesCustomized),
    experienceBlocks: normalizeBlocks(p.blocks),
    skillProfile: parseSkillProfile(p.settings),
    baseCv: p.baseCv ?? "",
    cvFormat: p.cvFormat ?? "",
    skills: Array.isArray(p.skills) ? p.skills : [],
    settings: parseHuntSettings(p.settings),
    mcpSecret: p.mcpSecret ?? "",
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toApiTokenUI(token: ApiToken): ApiTokenUI {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    scopes: token.scopes,
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
    revokedAt: token.revokedAt?.toISOString() ?? null,
    createdAt: token.createdAt.toISOString(),
  };
}

export function toKitUI(kit: Kit): KitUI {
  return {
    id: kit.id,
    version: kit.version,
    status: kit.status === "Approved" ? "Approved" : "Draft",
    generationMode: kit.generationMode,
    approvedAt: kit.approvedAt?.toISOString() ?? null,
    warnings: Array.isArray(kit.warnings) ? kit.warnings : [],
    analysis: normalizeAnalysis(kit.analysis),
    cv: normalizeCv(kit.cv),
    coverLetter: kit.coverLetter,
    portfolioAngle: kit.portfolioAngle,
    dm: kit.dm,
    followUp5: kit.followUp5,
    followUp12: kit.followUp12,
    createdAt: kit.createdAt.toISOString(),
  };
}

function blockRelevance(block: ExperienceBlock, terms: string[]): number {
  const haystack = `${block.title} ${block.employer} ${block.summary} ${block.skills.join(" ")} ${block.bullets.join(" ")}`.toLowerCase();
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

function buildCv(title: string, keywords: string[], profile: ProfileUI): KitCv {
  const terms = [...keywords, ...title.split(/\s+/).filter((word) => word.length > 3)]
    .map((term) => term.toLowerCase())
    .filter(Boolean);

  const ordered = [...profile.experienceBlocks].sort(
    (a, b) => blockRelevance(b, terms) - blockRelevance(a, terms),
  );

  const skills = Array.from(
    new Set([
      ...keywords,
      ...profile.experienceBlocks.flatMap((block) => block.skills),
      ...profile.skills,
    ]),
  ).slice(0, 16);

  return {
    name: profile.name,
    contact: profile.contact,
    site: profile.site,
    education: profile.education,
    headline: [title, profile.headline].filter(Boolean).join(" • "),
    summary: profile.summary,
    skills,
    sectionOrder: profile.cvFormat
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    blocks: ordered.map((block) => ({
      blockId: block.id,
      bullets: block.bullets.map((text, src) => ({ text, src })),
    })),
  };
}

export function buildDraftCv(job: Job, profile: ProfileUI): KitCv {
  return buildCv(job.title, job.keywords, profile);
}

export function buildDraftCvFromUI(job: JobUI, profile: ProfileUI): KitCv {
  return buildCv(job.role, job.matchedSkills, profile);
}

export function toJobUI(
  job: Job & { kits: Kit[] },
  profile: ProfileUI,
  now = new Date(),
): JobUI {
  const kits = job.kits.map(toKitUI);
  const latestKit = kits[0] ?? null;
  const appliedKit = kits.find((kit) => kit.id === job.appliedKitId) ?? null;
  const jdSummary = job.jdText.replace(/\s+/g, " ").trim();
  const daysSinceApplied = job.appliedAt ? addisDaysBetween(job.appliedAt, now) : 0;
  const followUpDue =
    !!job.appliedAt &&
    ["Applied", "Follow-up"].includes(job.status) &&
    daysSinceApplied >= 5;

  const fit = evaluateFit(
    {
      fitScore: job.fitScore,
      keywords: job.keywords,
      missing: job.missing,
      hiresEthiopia: job.hiresEthiopia,
      payUsdMonth: job.payUsdMonth,
      tzGapHours: job.tzGapHours,
      contractType: job.contractType,
      locationScope: normalizeLocationScope(job.locationScope),
      offersRelocation: job.offersRelocation,
      workMode: job.workMode,
      locationCountry: job.locationCountry,
    },
    profile.settings.dealbreakers,
  );

  const skillMatches = classifyJobSkills(
    job.jdText,
    profile.skills,
    profile.skillProfile,
    [...job.keywords, ...job.missing],
  );
  const adjacentSkills = skillMatches
    .filter((match) => match.kind === "adjacent")
    .map((match) => match.skill);
  const learnableSkills = skillMatches
    .filter((match) => match.learnable && match.kind !== "matched")
    .map((match) => match.skill);

  return {
    id: job.id,
    role: job.title,
    company: job.company,
    workMode: job.workMode,
    salary: job.salary,
    status: job.status,
    appliedAt: job.appliedAt ? job.appliedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
    daysSinceApplied,
    followUpDue,
    fitScore: fit.fitScore,
    url: job.url,
    matchedSkills: fit.matchedSkills,
    missingSkills: fit.missingSkills,
    skillMatches,
    adjacentSkills,
    learnableSkills,
    jdSummary: jdSummary.slice(0, 180) + (jdSummary.length > 180 ? "…" : ""),
    jdText: job.jdText,
    latestKit,
    kits,
    appliedKitId: job.appliedKitId ?? null,
    appliedKitVersion: appliedKit?.version ?? null,
    applicationUrl: job.applicationUrl,
    applicationReference: job.applicationReference,
    applicationMethod: job.applicationMethod,
    draftCv: buildDraftCv(job, profile),

    contact: job.contact,
    deadline: job.deadline ? job.deadline.toISOString() : null,
    payUsdMonth: job.payUsdMonth,
    tzGapHours: job.tzGapHours,
    hiresEthiopia: job.hiresEthiopia,
    contractType: job.contractType,
    location: job.location,
    locationCountry: job.locationCountry,
    locationScope: normalizeLocationScope(job.locationScope),
    offersRelocation: job.offersRelocation,
    seniority: job.seniority,
    notes: job.notes,
    needsReview: job.needsReview,
    source: job.source,
    isDemo: job.isDemo,
    archivedAt: job.archivedAt ? job.archivedAt.toISOString() : null,
    archivedReason: job.archivedReason,
    expired: isDeadlineExpired(job.deadline, now),
    extraction: job.extraction,
    dealbreakers: fit.dealbreakers,
    unknowns: fit.unknowns,
    blocked: fit.blocked,
  };
}
