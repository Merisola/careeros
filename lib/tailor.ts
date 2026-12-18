import { Prisma, type Job, type Kit, type Profile } from "@prisma/client";
import { z } from "zod";
import { db, getProfile } from "./db";
import { factLockMessage, verifyCv } from "./guardrails";
import { chatJson, llmConfig, LlmError, type LlmFailure } from "./llm";
import { classifyJobSkills, enrichSkillMatches } from "./skills";
import type {
  ExperienceBlock,
  JobUI,
  KitAnalysis,
  KitBlockReason,
  KitCv,
  KitCvBlock,
  KitDiffEntry,
  KitSection,
  KitSource,
  KitTextChange,
  KitUI,
  ProfileUI,
  SkillMatch,
} from "./types";
import { formatBlockPeriod, normalizeAnalysis, normalizeBlocks, normalizeCv, toJobUI, toKitUI, toProfileUI } from "./ui";

type JobWithKits = Job & { kits: Kit[] };

export class KitError extends Error {}

export type TailorMeta = {
  mode: "ai" | "draft";
  provider: string | null;
  fallbacks: string[];
  /** Per-provider failure details when the chain fell back or gave up. */
  failures: LlmFailure[];
  ms: number;
};

const MAX_BLOCKS = 4;
const MAX_BULLETS = 4;
const MAX_SKILLS = 18;

const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

const asText = (value: string | null | undefined) => (value ?? "").toLowerCase();

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** How the Master Profile stands against this JD: does it cover it, or fall short? */
type ProfilePosture = {
  /** True when the JD asks for at least one skill the profile cannot already claim. */
  hasGaps: boolean;
  matched: string[];
  adjacent: string[];
  gaps: string[];
};

/**
 * The "stick to mine" vs "keep up" signal. When the profile covers every JD
 * requirement (no gaps) the engine stays close to the candidate's own wording,
 * especially the summary. When the JD asks for more than the profile has, it
 * leads with matched/adjacent evidence and surfaces the gaps as learnable
 * quick wins — without ever inventing a claim.
 */
export function profilePosture(
  job: { jdText: string; keywords: string[]; missing: string[] },
  profile: ProfileUI,
  skillMatches: SkillMatch[] = [],
): ProfilePosture {
  const matches = skillMatches.length
    ? skillMatches
    : classifyJobSkills(job.jdText, profile.skills, profile.skillProfile, [
        ...job.keywords,
        ...job.missing,
      ]);
  const matched = matches.filter((match) => match.kind === "matched").map((match) => match.skill);
  const adjacent = matches.filter((match) => match.kind === "adjacent").map((match) => match.skill);
  const gaps = matches.filter((match) => match.kind === "gap").map((match) => match.skill);
  return { hasGaps: gaps.length > 0, matched, adjacent, gaps };
}

function profileTerms(job: { title: string; keywords: string[] }): string[] {
  return unique([
    ...job.keywords,
    ...job.title.split(/\s+/).filter((word) => word.length > 3),
  ]).map((term) => term.toLowerCase());
}

function blockHaystack(block: ExperienceBlock): string {
  return `${block.title} ${block.employer} ${block.summary} ${block.skills.join(" ")} ${block.bullets.join(" ")}`.toLowerCase();
}

function scoreBlock(block: ExperienceBlock, terms: string[]): number {
  const haystack = blockHaystack(block);
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}

function matchedTerms(block: ExperienceBlock, terms: string[]): string[] {
  const haystack = blockHaystack(block);
  return terms.filter((term) => haystack.includes(term));
}

function selectBlocks(job: Job, profile: ProfileUI) {
  const terms = profileTerms(job);
  const scored = profile.experienceBlocks.map((block, index) => ({
    block,
    index,
    score: scoreBlock(block, terms),
    terms: matchedTerms(block, terms),
  }));

  const positive = scored.filter((entry) => entry.score > 0);
  const chosen = (positive.length ? positive : scored).slice(0, MAX_BLOCKS);
  const chosenIds = new Set(chosen.map((entry) => entry.block.id));

  const selected: KitBlockReason[] = chosen.map((entry) => ({
    blockId: entry.block.id,
    employer: entry.block.employer,
    title: entry.block.title,
    reason: entry.terms.length
      ? `Matches the JD on ${entry.terms.slice(0, 4).join(", ")}.`
      : "Closest verified role when the JD has no direct keyword match.",
  }));

  const omitted: KitBlockReason[] = scored
    .filter((entry) => !chosenIds.has(entry.block.id))
    .map((entry) => ({
      blockId: entry.block.id,
      employer: entry.block.employer,
      title: entry.block.title,
      reason: entry.score
        ? `Lower relevance (${entry.score} matched term${entry.score === 1 ? "" : "s"}) than the selected roles.`
        : "No overlap with this job description.",
    }));

  return { selected, omitted, blocks: chosen.map((entry) => entry.block) };
}

function bulletRelevance(text: string, terms: string[]): number {
  const lower = text.toLowerCase();
  return terms.reduce((score, term) => score + (lower.includes(term) ? 1 : 0), 0);
}

function chooseBullets(block: ExperienceBlock, terms: string[]): { text: string; src: number }[] {
  return block.bullets
    .map((text, src) => ({ text, src, score: bulletRelevance(text, terms) }))
    .sort((a, b) => b.score - a.score || a.src - b.src)
    .slice(0, MAX_BULLETS)
    .sort((a, b) => a.src - b.src)
    .map(({ text, src }) => ({ text, src }));
}

function buildSkills(job: { keywords: string[] }, profile: ProfileUI, blocks: ExperienceBlock[]): string[] {
  const profileSkills = new Set(
    [...profile.skills, ...blocks.flatMap((block) => block.skills)].map((skill) => skill.toLowerCase()),
  );
  const matched = job.keywords.filter((keyword) => profileSkills.has(keyword.toLowerCase()));
  return unique([...matched, ...profile.skills, ...blocks.flatMap((block) => block.skills)]).slice(
    0,
    MAX_SKILLS,
  );
}

function buildSources(cv: KitCv, blocks: ExperienceBlock[]): KitSource[] {
  return cv.blocks.flatMap((cvBlock) => {
    const block = blocks.find((item) => item.id === cvBlock.blockId);
    if (!block) return [];
    return cvBlock.bullets.flatMap((bullet) => {
      const sourceText = block.bullets[bullet.src];
      if (sourceText === undefined) return [];
      return [
        {
          blockId: block.id,
          src: bullet.src,
          text: bullet.text,
          sourceText,
          employer: block.employer,
          title: block.title,
          period: formatBlockPeriod(block),
          verification: block.verification,
        },
      ];
    });
  });
}

/**
 * Build a real before/after diff between the Master Profile and the tailored
 * CV. Only fields that actually changed are included, and every entry carries
 * the JD terms (or adjacency) that justified it.
 */
export function buildChanges(
  cv: KitCv,
  profile: ProfileUI,
  job: { title: string; keywords: string[] },
  skillMatches: SkillMatch[] = [],
): KitTextChange[] {
  const changes: KitTextChange[] = [];
  const terms = profileTerms(job);

  const headlineBefore = profile.headline.trim();
  const headlineAfter = (cv.headline ?? "").trim();
  if (headlineAfter && headlineBefore !== headlineAfter) {
    changes.push({
      id: "headline",
      kind: "headline",
      label: "Headline",
      before: headlineBefore || "(no headline)",
      after: headlineAfter,
      reasons: [`Positioned for "${job.title}".`],
    });
  }

  const summaryBefore = profile.summary.trim();
  const summaryAfter = (cv.summary ?? "").trim();
  if (summaryAfter && summaryBefore !== summaryAfter) {
    const lower = summaryAfter.toLowerCase();
    const matched = job.keywords.filter((keyword) => lower.includes(keyword.toLowerCase())).slice(0, 4);
    const adjacent = skillMatches
      .filter((match) => match.kind === "adjacent" && lower.includes(match.skill.toLowerCase()))
      .slice(0, 2);
    changes.push({
      id: "summary",
      kind: "summary",
      label: "Executive summary",
      before: summaryBefore || "(no summary)",
      after: summaryAfter,
      reasons: unique([
        ...matched.map((keyword) => `Mirrors the JD's ${keyword} requirement.`),
        ...adjacent.map(
          (match) => `Frames your ${match.related.join(", ")} work as transferable to ${match.skill}.`,
        ),
        ...(matched.length || adjacent.length ? [] : ["Rephrased for this job description."]),
      ]),
    });
  }

  const beforeSkills = unique([
    ...profile.skills,
    ...profile.experienceBlocks.flatMap((block) => block.skills),
  ]);
  const afterSkills = cv.skills ?? [];
  const sameSkills =
    beforeSkills.length === afterSkills.length &&
    beforeSkills.every((skill, index) => skill.toLowerCase() === afterSkills[index]?.toLowerCase());
  if (afterSkills.length && !sameSkills) {
    const added = afterSkills.filter(
      (skill) => !beforeSkills.some((before) => before.toLowerCase() === skill.toLowerCase()),
    );
    const beforeIndex = new Map(beforeSkills.map((skill, index) => [skill.toLowerCase(), index]));
    const moved = afterSkills.filter((skill) => {
      const index = beforeIndex.get(skill.toLowerCase());
      return index !== undefined && index !== afterSkills.indexOf(skill);
    });
    changes.push({
      id: "skills",
      kind: "skills",
      label: "Core competencies",
      before: beforeSkills.slice(0, MAX_SKILLS).join(", "),
      after: afterSkills.join(", "),
      reasons: unique([
        ...added.slice(0, 4).map((skill) => `Pulled "${skill}" forward because the JD names it.`),
        ...(moved.length ? ["Reordered existing skills to match the JD's priorities."] : []),
        ...(!added.length && !moved.length ? ["Kept the same skills, ordered for this JD."] : []),
      ]),
    });
  }

  for (const cvBlock of cv.blocks) {
    const block = profile.experienceBlocks.find((item) => item.id === cvBlock.blockId);
    if (!block) continue;
    const adjacent = skillMatches
      .filter(
        (match) =>
          match.kind === "adjacent" &&
          match.related.some((related) =>
            block.skills.some((skill) => skill.toLowerCase() === related.toLowerCase()),
          ),
      )
      .map((match) => match.skill);

    for (const bullet of cvBlock.bullets) {
      const before = block.bullets[bullet.src];
      if (before === undefined) continue;
      const after = bullet.text;
      if (before.trim() === after.trim()) continue;
      const blockTerms = matchedTerms(block, terms).slice(0, 3);
      changes.push({
        id: `${block.id}-${bullet.src}`,
        kind: "bullet",
        label: `${block.title}${block.employer ? ` @ ${block.employer}` : ""}`,
        before,
        after,
        reasons: unique([
          ...blockTerms.map((term) => `JD keyword: ${term}.`),
          ...adjacent.slice(0, 2).map((skill) => `Leads with adjacent evidence for ${skill}.`),
          ...(blockTerms.length || adjacent.length ? [] : ["Tightened the wording for ATS scanning."]),
        ]),
      });
    }
  }

  return changes;
}

/**
 * Score of the tailored CV against this JD. Exact skills count fully, adjacent
 * (transferable) skills count partially because the CV frames them as evidence,
 * and real gaps still count against. Mirrors the 1-10 scale of the job fit.
 */
export function tailoredFitScore(matches: SkillMatch[]): number | null {
  if (!matches.length) return null;
  const matched = matches.filter((match) => match.kind === "matched").length;
  const adjacent = matches.filter((match) => match.kind === "adjacent").length;
  const gaps = matches.filter((match) => match.kind === "gap").length;
  const total = matched + adjacent + gaps;
  if (!total) return null;
  return Math.max(1, Math.min(10, Math.round(((matched + 0.6 * adjacent) / total) * 10)));
}

function buildAnalysis(input: {
  job: Job;
  profile: ProfileUI;
  cv: KitCv;
  mode: string;
  selected: KitBlockReason[];
  omitted: KitBlockReason[];
  warnings: string[];
  passed: boolean;
  retries: number;
  verifier: string;
  skillMatches?: SkillMatch[];
}): KitAnalysis {
  const sources = buildSources(input.cv, input.profile.experienceBlocks);
  const skillMatches =
    input.skillMatches ??
    classifyJobSkills(input.job.jdText, input.profile.skills, input.profile.skillProfile, [
      ...input.job.keywords,
      ...input.job.missing,
    ]);
  const supported = [
    ...input.profile.skills,
    ...input.profile.experienceBlocks.flatMap((block) => block.skills),
    ...input.profile.experienceBlocks.flatMap((block) => block.bullets),
    ...input.profile.experienceBlocks.flatMap((block) => [block.summary, block.title]),
  ]
    .join(" ")
    .toLowerCase();

  const matchedSkills = input.job.keywords.filter((keyword) =>
    supported.includes(keyword.toLowerCase()),
  );

  return {
    generatedAt: new Date().toISOString(),
    generationMode: input.mode,
    matchedSkills,
    missingQualifications: input.job.missing,
    selectedBlocks: input.selected,
    omittedBlocks: input.omitted,
    sources,
    warnings: unique(input.warnings),
    factLock: { passed: input.passed, retries: input.retries, verifier: input.verifier },
    sourceBlocks: deepClone(input.profile.experienceBlocks),
    profileUpdatedAt: input.profile.updatedAt,
    changes: buildChanges(input.cv, input.profile, input.job, skillMatches),
    skillMatches,
    tailoredFitScore: tailoredFitScore(skillMatches),
  };
}

function deterministicCopy(job: Job, profile: ProfileUI, cv: KitCv, selected: ExperienceBlock[]) {
  const top = cv.skills?.slice(0, 4).join(", ") || "delivery";
  const lead = selected[0];
  const first = lead?.bullets[0] ?? "";
  const angle = selected
    .slice(0, 3)
    .map(
      (block, index) =>
        `${index + 1}. ${block.employer || "Project"} — ${block.title}: ${block.summary || block.bullets[0] || "lead with this proof."}`,
    )
    .join("\n");

  return {
    coverLetter: `Hi ${job.company} team,\n\nYour ${job.title} role stood out because it asks for ${top}. ${
      lead
        ? `At ${lead.employer || "my current role"} I ${first.replace(/^[A-Z]/, (c) => c.toLowerCase())}`
        : "My background maps directly to the outcomes in the posting."
    }\n\nI would welcome the chance to discuss how I can help ${job.company} deliver with less friction.\n\nBest,\n${profile.name || "Meron"}`,
    portfolioAngle: angle || `Lead with the closest verified work for ${job.title}.`,
    dm: `Hi ${job.contact ? job.contact.split(" ")[0] : "there"}, I am applying for the ${job.title} role at ${job.company}. ${
      lead ? `My work at ${lead.employer || "my current role"} maps closely to ${top}.` : `I think my background fits ${top}.`
    } Open to a quick chat?`,
    followUp5: `Subject: Following up on ${job.title}\n\nHi ${
      job.contact ? job.contact.split(" ")[0] : "there"
    }, checking in on my application from ${job.appliedAt ? job.appliedAt.toISOString().slice(0, 10) : "last week"}. Happy to share anything else that helps.\n\nThanks,\n${profile.name || "Meron"}`,
    followUp12: `Subject: Still interested in ${job.company}\n\nHi ${
      job.contact ? job.contact.split(" ")[0] : "there"
    }, one more note on the ${job.title} role. I remain very interested and would welcome a short call.\n\nThanks,\n${profile.name || "Meron"}`,
  };
}

function draftKit(job: Job, profile: ProfileUI, skillMatches?: SkillMatch[]) {
  if (!profile.experienceBlocks.length) {
    throw new KitError("Add at least one experience block to your Master Profile before tailoring.");
  }

  const terms = profileTerms(job);
  const selection = selectBlocks(job, profile);
  const blocks: KitCvBlock[] = selection.blocks.map((block) => ({
    blockId: block.id,
    bullets: chooseBullets(block, terms),
  }));

  const cv: KitCv = {
    name: profile.name,
    contact: profile.contact,
    site: profile.site,
    education: profile.education,
    headline: [job.title, profile.headline].filter(Boolean).join(" • "),
    summary: profile.summary,
    skills: buildSkills(job, profile, selection.blocks),
    sectionOrder: profile.cvFormat
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    blocks,
  };

  const errors = verifyCv(cv, profile.experienceBlocks, { forbiddenSkills: job.missing });
  if (errors.length) {
    throw new KitError(factLockMessage(errors));
  }

  const warnings: string[] = [];
  if (!profile.summary.trim()) warnings.push("No profile summary yet; add one for a stronger CV header.");
  const unverified = selection.blocks.filter((block) => block.verification !== "verified");
  if (unverified.length) {
    warnings.push(
      `${unverified.length} selected role(s) still need verification: ${unverified
        .map((block) => block.title)
        .join(", ")}.`,
    );
  }
  if (job.missing.length) {
    const learnable = (skillMatches ?? [])
      .filter((match) => match.kind === "gap" && match.learnable)
      .map((match) => match.skill);
    warnings.push(
      `The CV does not claim these missing qualifications: ${job.missing.join(", ")}.` +
        (learnable.length ? ` Quick wins to close the gap: ${learnable.join(", ")}.` : ""),
    );
  }

  const analysis = buildAnalysis({
    job,
    profile,
    cv,
    mode: "draft",
    selected: selection.selected,
    omitted: selection.omitted,
    warnings,
    passed: true,
    retries: 0,
    verifier: "deterministic",
    skillMatches,
  });

  return {
    cv,
    analysis,
    ...deterministicCopy(job, profile, cv, selection.blocks),
  };
}

// ---------------------------------------------------------------------------
// Optional AI tailoring
// ---------------------------------------------------------------------------

const AiBullet = z.object({ text: z.string().min(1), src: z.number().int().nonnegative() });
const AiBlock = z.object({ blockId: z.string().min(1), bullets: z.array(AiBullet).min(1) });
const AiResult = z.object({
  headline: z.string().optional(),
  summary: z.string().optional(),
  skills: z.array(z.string()).optional(),
  blocks: z.array(AiBlock).min(1),
  coverLetter: z.string().optional(),
  portfolioAngle: z.string().optional(),
  dm: z.string().optional(),
  followUp5: z.string().optional(),
  followUp12: z.string().optional(),
  selectedBlocks: z.array(z.object({ blockId: z.string(), reason: z.string() })).optional(),
  omittedBlocks: z.array(z.object({ blockId: z.string(), reason: z.string() })).optional(),
  warnings: z.array(z.string()).optional(),
});

function profileForPrompt(profile: ProfileUI) {
  return {
    name: profile.name,
    headline: profile.headline,
    summary: profile.summary,
    skills: profile.skills,
    blocks: profile.experienceBlocks.map((block) => ({
      blockId: block.id,
      employer: block.employer,
      title: block.title,
      employmentType: block.employmentType,
      period: formatBlockPeriod(block),
      location: block.location,
      summary: block.summary,
      skills: block.skills,
      verification: block.verification,
      bullets: block.bullets.map((text, src) => ({ src, text })),
    })),
  };
}

/** True when an AI summary invents a number, date, or a missing qualification. */
export function summaryUnsupported(summary: string, job: { missing: string[] }, profile: ProfileUI): boolean {
  const allowed = `${profile.summary} ${profile.baseCv} ${profile.experienceBlocks
    .flatMap((block) => [block.summary, ...block.bullets])
    .join(" ")}`.toLowerCase();
  const numbers = summary.match(/\d[\d,.]*%?/g) ?? [];
  const dates =
    summary.match(
      /\b(?:19|20)\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi,
    ) ?? [];
  return (
    numbers.some((value) => !allowed.includes(value.toLowerCase())) ||
    dates.some((value) => !allowed.includes(value.toLowerCase())) ||
    job.missing.some(
      (skill) =>
        summary.toLowerCase().includes(skill.toLowerCase()) &&
        !allowed.includes(skill.toLowerCase()),
    )
  );
}

/**
 * The headline must never lose the candidate's own headline. An AI result is
 * kept only when it still contains the profile headline; otherwise we fall back
 * to the additive form that prepends the job title without removing anything.
 */
export function preserveHeadline(candidate: string, job: { title: string }, profile: ProfileUI): string {
  const profileHeadline = profile.headline.trim();
  const trimmed = candidate.trim();
  if (!trimmed) return [job.title, profileHeadline].filter(Boolean).join(" • ");
  if (profileHeadline && !trimmed.toLowerCase().includes(profileHeadline.toLowerCase())) {
    return [job.title, profileHeadline].filter(Boolean).join(" • ");
  }
  return trimmed;
}

function sanitizeAiResult(
  raw: unknown,
  job: Job,
  profile: ProfileUI,
): {
  cv: KitCv;
  selected: KitBlockReason[];
  omitted: KitBlockReason[];
  warnings: string[];
  copy: {
    coverLetter: string;
    portfolioAngle: string;
    dm: string;
    followUp5: string;
    followUp12: string;
  };
} {
  const parsed = AiResult.parse(raw);
  const known = new Map(profile.experienceBlocks.map((block) => [block.id, block]));

  const blocks: KitCvBlock[] = [];
  for (const entry of parsed.blocks) {
    const source = known.get(entry.blockId);
    if (!source) continue;
    const bullets = entry.bullets
      .filter((bullet) => Number.isInteger(bullet.src) && bullet.src >= 0 && bullet.src < source.bullets.length)
      .slice(0, MAX_BULLETS + 1);
    if (bullets.length) blocks.push({ blockId: entry.blockId, bullets });
    if (blocks.length >= MAX_BLOCKS) break;
  }

  if (!blocks.length) throw new KitError("AI tailoring returned no usable experience blocks.");

  const selectedIds = new Set(blocks.map((block) => block.blockId));
  const missingLower = new Set(job.missing.map((skill) => skill.toLowerCase()));
  const supportedSkills = new Set(
    [...profile.skills, ...profile.experienceBlocks.flatMap((block) => block.skills)].map((skill) =>
      skill.toLowerCase(),
    ),
  );
  const skills = unique(parsed.skills ?? [])
    .filter((skill) => !missingLower.has(skill.toLowerCase()) || supportedSkills.has(skill.toLowerCase()))
    .slice(0, MAX_SKILLS);

  const summary = (parsed.summary ?? "").trim();
  const summaryInvalid = summary ? summaryUnsupported(summary, job, profile) : false;

  const warnings = [...(parsed.warnings ?? [])];
  if (summary && summaryInvalid) {
    warnings.push("AI summary contained unsupported numbers, dates, or missing qualifications; used the profile summary instead.");
  }

  const cv: KitCv = {
    name: profile.name,
    contact: profile.contact,
    site: profile.site,
    education: profile.education,
    headline: preserveHeadline(parsed.headline ?? "", job, profile),
    summary: summary && !summaryInvalid ? summary : profile.summary,
    skills: skills.length ? skills : profile.skills.slice(0, MAX_SKILLS),
    sectionOrder: profile.cvFormat
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    blocks,
  };

  const selected: KitBlockReason[] = blocks.map((cvBlock) => {
    const source = known.get(cvBlock.blockId)!;
    const aiReason = parsed.selectedBlocks?.find((entry) => entry.blockId === cvBlock.blockId)?.reason;
    return {
      blockId: source.id,
      employer: source.employer,
      title: source.title,
      reason: aiReason || "Selected by the tailoring model for this JD.",
    };
  });
  const omitted: KitBlockReason[] = profile.experienceBlocks
    .filter((block) => !selectedIds.has(block.id))
    .map((block) => ({
      blockId: block.id,
      employer: block.employer,
      title: block.title,
      reason:
        parsed.omittedBlocks?.find((entry) => entry.blockId === block.id)?.reason ||
        "Left out to keep the CV focused on the strongest matching evidence.",
    }));

  const fallback = deterministicCopy(job, profile, cv, blocks.map((block) => known.get(block.blockId)!));
  return {
    cv,
    selected,
    omitted,
    warnings,
    copy: {
      coverLetter: (parsed.coverLetter ?? "").trim() || fallback.coverLetter,
      portfolioAngle: (parsed.portfolioAngle ?? "").trim() || fallback.portfolioAngle,
      dm: (parsed.dm ?? "").trim() || fallback.dm,
      followUp5: (parsed.followUp5 ?? "").trim() || fallback.followUp5,
      followUp12: (parsed.followUp12 ?? "").trim() || fallback.followUp12,
    },
  };
}

async function aiDraft(job: Job, profile: ProfileUI, skillMatches: SkillMatch[]): Promise<{
  cv: KitCv;
  analysis: KitAnalysis;
  coverLetter: string;
  portfolioAngle: string;
  dm: string;
  followUp5: string;
  followUp12: string;
  provider: string;
  fallbacks: string[];
  failures: LlmFailure[];
  ms: number;
}> {
  const system = [
    "You are CareerOS, a strict CV tailoring engine.",
    "Return one JSON object and nothing else.",
    "Rules:",
    "- Only use blockId values from the supplied profile.",
    "- Every bullet must include the exact src index of the source bullet it rewrites.",
    "- Rephrase for relevance, but never add numbers, dates, employers, titles, technologies, or responsibilities that are not in that source bullet or the role's skills/summary.",
    "- Never claim a missing qualification.",
    "- skillGuidance lists adjacent skills that are transferable and gaps that must not be claimed. You may mention an adjacent skill only as supporting context; never rewrite it as direct experience.",
    "- Weave the exact matched skills into the summary and into as many bullet rewrites as naturally fit, so the CV reads as an obvious match for the JD. Lead the summary with the top 2-3 matched skills.",
    "- summaryPolicy tells you the candidate's posture. When it is 'covers' (no gaps), preserve the candidate's own summary and only lightly rephrase or add a short matched-skill clause — never remove or weaken their claims. When it is 'falls-short', lead with matched skills and frame adjacent skills as transferable, never claiming the gaps.",
    "- The headline must always contain the candidate's existing headline verbatim; you may add the job title or a matched skill around it but never remove or reword it.",
    "- Keep 3-4 bullets per role and at most 4 roles.",
    "- Write a concise tailored summary and a complete kit: coverLetter, portfolioAngle, dm, followUp5, followUp12.",
    "- Do not use placeholders like [metric] or [add number].",
    "JSON shape:",
    '{"headline":string,"summary":string,"skills":string[],"blocks":[{"blockId":string,"bullets":[{"text":string,"src":number}]}],"coverLetter":string,"portfolioAngle":string,"dm":string,"followUp5":string,"followUp12":string,"selectedBlocks":[{"blockId":string,"reason":string}],"omittedBlocks":[{"blockId":string,"reason":string}],"warnings":string[]}',
  ].join("\n");

  const user = JSON.stringify(
    {
      job: {
        title: job.title,
        company: job.company,
        workMode: job.workMode,
        jdText: job.jdText.slice(0, 12_000),
        matchedKeywords: job.keywords,
        missingQualifications: job.missing,
      },
      profile: profileForPrompt(profile),
      summaryPolicy: profilePosture(job, profile, skillMatches).hasGaps ? "falls-short" : "covers",
      skillGuidance: {
        exact: skillMatches.filter((match) => match.kind === "matched").map((match) => match.skill),
        adjacent: skillMatches
          .filter((match) => match.kind === "adjacent")
          .map((match) => ({ skill: match.skill, related: match.related, effort: match.effort })),
        gaps: skillMatches.filter((match) => match.kind === "gap").map((match) => match.skill),
      },
    },
    null,
    2,
  );

  let retries = 0;
  let lastErrors: string[] = [];
  let prompt = user;
  let provider = "";
  let fallbacks: string[] = [];
  let failures: LlmFailure[] = [];
  let elapsed = 0;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await chatJson(system, prompt, {
      validate: (raw) => AiResult.parse(raw),
    });
    provider = response.provider;
    fallbacks = response.fallbacks;
    failures = response.failures;
    elapsed = response.ms;

    const result = sanitizeAiResult(response.data, job, profile);
    const errors = verifyCv(result.cv, profile.experienceBlocks, { forbiddenSkills: job.missing });

    if (!errors.length) {
      const providerWarnings = fallbacks.length
        ? [`AI tailored with ${provider} after ${fallbacks.join(", ")} failed.`]
        : [`AI tailored with ${provider}.`];
      const analysis = buildAnalysis({
        job,
        profile,
        cv: result.cv,
        mode: "ai",
        selected: result.selected,
        omitted: result.omitted,
        warnings: [...result.warnings, ...providerWarnings],
        passed: true,
        retries,
        verifier: "deterministic",
        skillMatches,
      });
      return {
        cv: result.cv,
        analysis,
        provider,
        fallbacks,
        failures,
        ms: elapsed,
        ...result.copy,
      };
    }

    lastErrors = errors;
    retries += 1;
    prompt = `${user}\n\nYour previous answer failed the fact-lock verifier:\n${errors
      .map((error) => `- ${error}`)
      .join("\n")}\nFix every issue. Do not add facts.`;
  }

  throw new KitError(
    `AI tailoring failed fact-lock after ${retries} retries: ${lastErrors.join("; ")}`,
  );
}

// ---------------------------------------------------------------------------
// Public lifecycle operations
// ---------------------------------------------------------------------------

export async function loadJobUIWithKits(jobId: number): Promise<JobUI | null> {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({
      where: { id: jobId },
      include: { kits: { orderBy: { version: "desc" } } },
    }),
  ]);
  if (!job) return null;
  return toJobUI(job, toProfileUI(profileRow));
}

function nextVersion(kits: { version: number }[]): number {
  return kits.reduce((max, kit) => Math.max(max, kit.version), 0) + 1;
}

export async function tailorJob(
  jobId: number,
  options: { mode?: "ai" | "draft" } = {},
): Promise<{ job: JobUI; kit: KitUI; meta: TailorMeta }> {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id: jobId }, include: { kits: { orderBy: { version: "desc" } } } }),
  ]);
  if (!job) throw new KitError("Job not found.");
  if (job.isDemo) throw new KitError("Demo jobs cannot be tailored.");

  const profile = toProfileUI(profileRow);
  const wantsAi = options.mode !== "draft" && !!llmConfig();
  const extraTerms = [...job.keywords, ...job.missing];
  // Classify once per run. AI runs may enrich unknown gaps with the adjacency
  // fallback; deterministic runs never call an LLM.
  const skillMatches = wantsAi
    ? await enrichSkillMatches(job.jdText, profile.skills, profile.skillProfile, extraTerms)
    : classifyJobSkills(job.jdText, profile.skills, profile.skillProfile, extraTerms);
  let generated: Awaited<ReturnType<typeof aiDraft>> | ReturnType<typeof draftKit>;
  let mode = "draft";
  let meta: TailorMeta = { mode: "draft", provider: null, fallbacks: [], failures: [], ms: 0 };

  if (wantsAi) {
    try {
      const aiResult = await aiDraft(job, profile, skillMatches);
      generated = aiResult;
      mode = "ai";
      meta = {
        mode: "ai",
        provider: aiResult.provider,
        fallbacks: aiResult.fallbacks,
        failures: aiResult.failures,
        ms: aiResult.ms,
      };
    } catch (error) {
      const fallback = draftKit(job, profile, skillMatches);
      const failures = error instanceof LlmError ? error.failures : [];
      const detail =
        error instanceof Error ? error.message : "unknown error";
      fallback.analysis.warnings = unique([
        ...fallback.analysis.warnings,
        `AI tailoring was unavailable (${detail}). Used the deterministic draft instead.`,
      ]);
      generated = fallback;
      meta = { mode: "draft", provider: null, fallbacks: [], failures, ms: 0 };
    }
  } else {
    generated = draftKit(job, profile, skillMatches);
    if (options.mode !== "draft" && !llmConfig()) {
      generated.analysis.warnings = unique([
        ...generated.analysis.warnings,
        "AI is not configured, so this is the deterministic draft. Review it before approving.",
      ]);
    }
  }

  const version = nextVersion(job.kits);
  const kit = await db.$transaction(async (tx) => {
    const created = await tx.kit.create({
      data: {
        jobId,
        version,
        status: "Draft",
        generationMode: mode,
        warnings: generated.analysis.warnings,
        analysis: generated.analysis as unknown as Prisma.InputJsonValue,
        cv: generated.cv as unknown as Prisma.InputJsonValue,
        coverLetter: generated.coverLetter,
        portfolioAngle: generated.portfolioAngle,
        dm: generated.dm,
        followUp5: generated.followUp5,
        followUp12: generated.followUp12,
      },
    });
    await tx.job.updateMany({
      where: { id: jobId, status: "Saved" },
      data: { status: "Tailored" },
    });
    return created;
  });

  const updated = await loadJobUIWithKits(jobId);
  if (!updated) throw new KitError("Job not found after tailoring.");
  return { job: updated, kit: toKitUI(kit), meta };
}

function sourceBlocksFor(kit: Kit, profile: ProfileUI): ExperienceBlock[] {
  const analysis = normalizeAnalysis(kit.analysis);
  return analysis.sourceBlocks?.length ? analysis.sourceBlocks : profile.experienceBlocks;
}

export async function approveKitVersion(jobId: number, kitId: number): Promise<JobUI> {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id: jobId }, include: { kits: true } }),
  ]);
  if (!job) throw new KitError("Job not found.");

  const kit = job.kits.find((item) => item.id === kitId);
  if (!kit) throw new KitError("That kit version does not belong to this job.");
  if (kit.status === "Approved") {
    const current = await loadJobUIWithKits(jobId);
    if (!current) throw new KitError("Job not found.");
    return current;
  }

  const profile = toProfileUI(profileRow);
  const cv = normalizeCv(kit.cv);
  const blocks = sourceBlocksFor(kit, profile);
  const errors = verifyCv(cv, blocks, { forbiddenSkills: job.missing });
  if (errors.length) throw new KitError(factLockMessage(errors));

  const analysis = normalizeAnalysis(kit.analysis);
  analysis.factLock = {
    passed: true,
    retries: analysis.factLock?.retries ?? 0,
    verifier: analysis.factLock?.verifier ?? "deterministic",
  };
  analysis.sourceBlocks = analysis.sourceBlocks?.length ? analysis.sourceBlocks : deepClone(blocks);
  analysis.approvedSnapshotAt = new Date().toISOString();

  await db.kit.update({
    where: { id: kit.id },
    data: {
      status: "Approved",
      approvedAt: new Date(),
      warnings: analysis.warnings,
      analysis: analysis as unknown as Prisma.InputJsonValue,
    },
  });

  const updated = await loadJobUIWithKits(jobId);
  if (!updated) throw new KitError("Job not found.");
  return updated;
}

export type ApproveAndApplyOptions = {
  /** When true, move the job to Applied in the same call, linked to this kit. */
  markApplied?: boolean;
  applicationUrl?: string;
  applicationMethod?: string;
  applicationReference?: string;
  appliedAt?: Date | null;
  allowWithoutKit?: boolean;
};

/**
 * Approve an exact kit version and (optionally) mark the job Applied in one
 * shared flow. Used by both the HTTP approve route and the MCP approve_kit
 * tool so the two shells cannot drift on what "Approve → Applied" records.
 */
export async function approveAndApply(
  jobId: number,
  kitId: number,
  options: ApproveAndApplyOptions = {},
): Promise<JobUI> {
  const approved = await approveKitVersion(jobId, kitId);
  if (!options.markApplied) return approved;

  return updateApplicationTracking(jobId, {
    status: "Applied",
    appliedKitId: kitId,
    ...(options.appliedAt !== undefined ? { appliedAt: options.appliedAt } : {}),
    ...(options.applicationUrl !== undefined ? { applicationUrl: options.applicationUrl } : {}),
    ...(options.applicationMethod !== undefined
      ? { applicationMethod: options.applicationMethod }
      : {}),
    ...(options.applicationReference !== undefined
      ? { applicationReference: options.applicationReference }
      : {}),
    ...(options.allowWithoutKit !== undefined
      ? { allowWithoutKit: options.allowWithoutKit }
      : {}),
  });
}

/** Soft cap churn: after 2 existing versions, keep saving but nudge. */
const DRAFT_NUDGE_AFTER = 2;

export type SaveKitDraftMeta = {
  /** True when the edits matched the base kit exactly, so no version was created. */
  skipped: boolean;
  /** Draft versions on the job after this save (or currently, when skipped). */
  draftCount: number;
  /** Friendly nudge once the job already has 1–2 kit versions. */
  nudge: string | null;
};

export type SaveKitDraftResult = { job: JobUI; meta: SaveKitDraftMeta };

function sameKitContent(
  base: {
    cv: unknown;
    coverLetter: string;
    portfolioAngle: string;
    dm: string;
    followUp5: string;
    followUp12: string;
  },
  next: {
    cv: KitCv;
    coverLetter: string;
    portfolioAngle: string;
    dm: string;
    followUp5: string;
    followUp12: string;
  },
): boolean {
  return (
    base.coverLetter.trim() === next.coverLetter &&
    base.portfolioAngle.trim() === next.portfolioAngle &&
    base.dm.trim() === next.dm &&
    base.followUp5.trim() === next.followUp5 &&
    base.followUp12.trim() === next.followUp12 &&
    JSON.stringify(normalizeCv(base.cv)) === JSON.stringify(next.cv)
  );
}

function snippet(value: string, length = 220): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > length ? `${clean.slice(0, length)}…` : clean;
}

function diffKit(base: Kit, edits: {
  coverLetter: string;
  portfolioAngle: string;
  dm: string;
  followUp5: string;
  followUp12: string;
}): KitDiffEntry[] {
  const fields: [string, string, string][] = [
    ["Cover letter", base.coverLetter, edits.coverLetter],
    ["Portfolio angle", base.portfolioAngle, edits.portfolioAngle],
    ["LinkedIn DM", base.dm, edits.dm],
    ["Day-5 follow-up", base.followUp5, edits.followUp5],
    ["Day-12 follow-up", base.followUp12, edits.followUp12],
  ];
  return fields
    .filter(([, before, after]) => before.trim() !== after.trim())
    .map(([field, before, after]) => ({
      field,
      before: snippet(before),
      after: snippet(after),
    }));
}

export async function saveKitDraft(
  jobId: number,
  edits: {
    coverLetter?: string;
    portfolioAngle?: string;
    dm?: string;
    followUp5?: string;
    followUp12?: string;
    cv?: KitCv;
  },
  options: { kitId?: number } = {},
): Promise<SaveKitDraftResult> {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id: jobId }, include: { kits: { orderBy: { version: "desc" } } } }),
  ]);
  if (!job) throw new KitError("Job not found.");

  const profile = toProfileUI(profileRow);
  const base = options.kitId
    ? job.kits.find((kit) => kit.id === options.kitId)
    : job.kits[0];
  if (options.kitId && !base) throw new KitError("That kit version does not belong to this job.");

  const baseAnalysis = base ? normalizeAnalysis(base.analysis) : null;
  const blocks = base ? sourceBlocksFor(base, profile) : profile.experienceBlocks;
  const cv = edits.cv
    ? normalizeCv(edits.cv)
    : base
      ? normalizeCv(base.cv)
      : draftKit(job, profile).cv;
  const errors = verifyCv(cv, blocks, { forbiddenSkills: job.missing });
  if (errors.length) throw new KitError(factLockMessage(errors));

  const trimmed = {
    coverLetter: (edits.coverLetter ?? base?.coverLetter ?? "").trim(),
    portfolioAngle: (edits.portfolioAngle ?? base?.portfolioAngle ?? "").trim(),
    dm: (edits.dm ?? base?.dm ?? "").trim(),
    followUp5: (edits.followUp5 ?? base?.followUp5 ?? "").trim(),
    followUp12: (edits.followUp12 ?? base?.followUp12 ?? "").trim(),
  };
  const cvEdited = !!edits.cv;

  const currentDraftCount = job.kits.filter((kit) => kit.status === "Draft").length;

  // Suppress no-op saves: identical content would only mint an empty version
  // and bury the one that actually matters.
  if (base && sameKitContent(base, { ...trimmed, cv })) {
    const unchanged = await loadJobUIWithKits(jobId);
    if (!unchanged) throw new KitError("Job not found.");
    return {
      job: unchanged,
      meta: { skipped: true, draftCount: currentDraftCount, nudge: null },
    };
  }

  // Soft cap at 1–2 versions. Never blocks the save; just returns a nudge.
  const nudge =
    job.kits.length >= DRAFT_NUDGE_AFTER
      ? `Heads up: this job already has ${job.kits.length} kit versions. Aim for 1–2 kits max — approve the best one or edit the existing draft instead of stacking more versions.`
      : null;

  const version = nextVersion(job.kits);

  // Manual saves never call an LLM, but the classification and the diff against
  // the Master Profile must reflect the CV being saved right now.
  const savedSkillMatches = classifyJobSkills(job.jdText, profile.skills, profile.skillProfile, [
    ...job.keywords,
    ...job.missing,
  ]);

  const analysis: KitAnalysis = baseAnalysis
    ? {
        ...baseAnalysis,
        inheritedFrom: base
          ? { kitId: base.id, version: base.version, status: base.status === "Approved" ? "Approved" : "Draft" }
          : undefined,
        diff: base ? diffKit(base, trimmed) : undefined,
        changes: buildChanges(cv, profile, job, savedSkillMatches),
        skillMatches: savedSkillMatches,
        tailoredFitScore: tailoredFitScore(savedSkillMatches),
        warnings: unique([
          ...baseAnalysis.warnings,
          ...(base?.status === "Approved"
            ? [`This draft was created from approved kit v${base.version}. The approved version is unchanged.`]
            : []),
          ...(cvEdited ? ["The CV was edited by hand and re-validated against the fact-lock."] : []),
        ]),
        factLock: { passed: true, retries: baseAnalysis.factLock?.retries ?? 0, verifier: "deterministic" },
        sourceBlocks: baseAnalysis.sourceBlocks?.length ? baseAnalysis.sourceBlocks : deepClone(blocks),
        profileUpdatedAt: baseAnalysis.profileUpdatedAt ?? profile.updatedAt,
      }
    : buildAnalysis({
        job,
        profile,
        cv,
        mode: "manual",
        selected: [],
        omitted: [],
        warnings: cvEdited ? ["The CV was edited by hand and re-validated against the fact-lock."] : [],
        passed: true,
        retries: 0,
        verifier: "deterministic",
        skillMatches: savedSkillMatches,
      });

  await db.$transaction(async (tx) => {
    await tx.kit.create({
      data: {
        jobId,
        version,
        status: "Draft",
        generationMode: base ? "manual" : "draft",
        approvedAt: null,
        warnings: analysis.warnings,
        analysis: analysis as unknown as Prisma.InputJsonValue,
        cv: cv as unknown as Prisma.InputJsonValue,
        coverLetter: trimmed.coverLetter,
        portfolioAngle: trimmed.portfolioAngle,
        dm: trimmed.dm,
        followUp5: trimmed.followUp5,
        followUp12: trimmed.followUp12,
      },
    });
    await tx.job.updateMany({
      where: { id: jobId, status: "Saved" },
      data: { status: "Tailored" },
    });
  });

  const updated = await loadJobUIWithKits(jobId);
  if (!updated) throw new KitError("Job not found.");
  return {
    job: updated,
    meta: { skipped: false, draftCount: currentDraftCount + 1, nudge },
  };
}

// ---------------------------------------------------------------------------
// Per-field regeneration (granular CV fields)
// ---------------------------------------------------------------------------

const AiHeadline = z.object({ headline: z.string().min(1) });
const AiSummary = z.object({ summary: z.string().min(1) });
const AiBlockRegen = z.object({ bullets: z.array(AiBullet).min(1) });

const GRANULAR_CV_SECTIONS = ["headline", "summary", "skills", "block"] as const;
type GranularCvSection = (typeof GRANULAR_CV_SECTIONS)[number];

/** Deterministic per-field regeneration — free, no LLM call. */
export function deterministicRegenerateCvField(
  job: { title: string; keywords: string[] },
  profile: ProfileUI,
  cv: KitCv,
  section: GranularCvSection,
  blockId: string | undefined,
  blocks: ExperienceBlock[],
): KitCv {
  switch (section) {
    case "headline":
      return { ...cv, headline: [job.title, profile.headline].filter(Boolean).join(" • ") };
    case "summary":
      return { ...cv, summary: profile.summary };
    case "skills": {
      const selected = cv.blocks.flatMap((cvBlock) => {
        const block = blocks.find((item) => item.id === cvBlock.blockId);
        return block ? [block] : [];
      });
      return { ...cv, skills: buildSkills(job, profile, selected) };
    }
    case "block": {
      const block = blocks.find((item) => item.id === blockId);
      if (!block) throw new KitError("Unknown experience block.");
      const terms = profileTerms(job);
      return {
        ...cv,
        blocks: cv.blocks.map((cvBlock) =>
          cvBlock.blockId === blockId ? { blockId, bullets: chooseBullets(block, terms) } : cvBlock,
        ),
      };
    }
  }
}

/**
 * Focused AI regeneration for a single CV field. Returns null when AI is not
 * configured or fails, so the caller falls back to the deterministic version.
 * The prompt and payload cover only one field — far cheaper than a full kit.
 */
async function aiRegenerateCvField(
  job: Job,
  profile: ProfileUI,
  cv: KitCv,
  section: "headline" | "summary" | "block",
  blockId: string | undefined,
  blocks: ExperienceBlock[],
  skillMatches: SkillMatch[],
): Promise<KitCv | null> {
  if (!llmConfig()) return null;
  const posture = profilePosture(job, profile, skillMatches);

  const system = [
    "You are CareerOS, a strict CV tailoring engine.",
    "Return one JSON object and nothing else.",
    "Rules:",
    "- Only use facts from the supplied profile and job. Never invent numbers, dates, employers, titles, technologies, or responsibilities.",
    "- Never claim a missing qualification.",
    "- Keep the candidate's own wording where it already fits; rephrase only to improve relevance.",
  ].join("\n");

  const user = (() => {
    switch (section) {
      case "headline":
        return JSON.stringify(
          {
            field: "headline",
            job: { title: job.title, company: job.company },
            existingHeadline: profile.headline,
            matchedSkills: posture.matched.slice(0, 5),
            instruction:
              "Write a headline that ALWAYS contains the existing headline verbatim. You may add the job title or a top matched skill around it, but never remove or reword the existing headline.",
          },
          null,
          2,
        );
      case "summary":
        return JSON.stringify(
          {
            field: "summary",
            job: { title: job.title, company: job.company, jdText: job.jdText.slice(0, 6_000) },
            existingSummary: profile.summary,
            matchedSkills: posture.matched,
            adjacentSkills: posture.adjacent,
            summaryPolicy: posture.hasGaps ? "falls-short" : "covers",
            instruction: posture.hasGaps
              ? "Lead the summary with the matched and adjacent skills; frame adjacent skills as transferable; never claim the gaps."
              : "Keep the existing summary nearly intact. Lightly rephrase and optionally add one short clause naming the top matched skills, but never remove or weaken the candidate's own claims.",
          },
          null,
          2,
        );
      case "block": {
        const block = blocks.find((item) => item.id === blockId);
        if (!block) return null;
        return JSON.stringify(
          {
            field: "block",
            job: { title: job.title, company: job.company, jdText: job.jdText.slice(0, 6_000) },
            block: {
              blockId: block.id,
              employer: block.employer,
              title: block.title,
              summary: block.summary,
              skills: block.skills,
              bullets: block.bullets.map((text, src) => ({ src, text })),
            },
            skillGuidance: {
              exact: skillMatches.filter((match) => match.kind === "matched").map((match) => match.skill),
              adjacent: skillMatches
                .filter((match) => match.kind === "adjacent")
                .map((match) => ({ skill: match.skill, related: match.related })),
            },
            instruction:
              "Rewrite this one role's bullets for relevance, keeping 3-4 bullets. Every bullet must include the exact src index of the source bullet it rewrites. Never add numbers, dates, technologies, or responsibilities not in the source bullet.",
          },
          null,
          2,
        );
      }
    }
  })();

  if (!user) return null;

  try {
    const response = await chatJson(system, user, {
      validate: (raw) => {
        if (section === "headline") AiHeadline.parse(raw);
        else if (section === "summary") AiSummary.parse(raw);
        else AiBlockRegen.parse(raw);
      },
    });

    if (section === "headline") {
      const parsed = AiHeadline.parse(response.data);
      return { ...cv, headline: preserveHeadline(parsed.headline, job, profile) };
    }
    if (section === "summary") {
      const parsed = AiSummary.parse(response.data);
      const summary = parsed.summary.trim();
      if (!summary || summaryUnsupported(summary, job, profile)) return null;
      return { ...cv, summary };
    }

    const block = blocks.find((item) => item.id === blockId);
    if (!block) return null;
    const parsed = AiBlockRegen.parse(response.data);
    const bullets = parsed.bullets
      .filter(
        (bullet) =>
          Number.isInteger(bullet.src) && bullet.src >= 0 && bullet.src < block.bullets.length,
      )
      .slice(0, MAX_BULLETS + 1);
    if (!bullets.length) return null;
    return {
      ...cv,
      blocks: cv.blocks.map((cvBlock) =>
        cvBlock.blockId === blockId ? { blockId, bullets } : cvBlock,
      ),
    };
  } catch {
    return null;
  }
}

/**
 * Regenerate a single kit section without saving. Returns fresh content (the
 * CV, or one text asset) that the studio shows for review before the user saves
 * it as a new draft version. Granular CV fields (`headline`, `summary`,
 * `skills`, `block`) regenerate just that piece; `block` also requires the
 * `blockId`.
 */
export async function regenerateKitSection(
  jobId: number,
  kitId: number,
  section: KitSection,
  blockId?: string,
): Promise<{ section: KitSection; cv?: KitCv; text?: string }> {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id: jobId }, include: { kits: true } }),
  ]);
  if (!job) throw new KitError("Job not found.");
  const kit = job.kits.find((item) => item.id === kitId);
  if (!kit) throw new KitError("That kit version does not belong to this job.");

  const profile = toProfileUI(profileRow);
  const blocks = sourceBlocksFor(kit, profile);

  if (section === "cv") {
    const generated = draftKit(job, profile);
    return { section, cv: generated.cv };
  }

  if (GRANULAR_CV_SECTIONS.includes(section as GranularCvSection)) {
    const field = section as GranularCvSection;
    if (field === "block" && !blockId) {
      throw new KitError("A blockId is required to regenerate an experience block.");
    }
    const cv = normalizeCv(kit.cv);
    const extraTerms = [...job.keywords, ...job.missing];
    const skillMatches = classifyJobSkills(job.jdText, profile.skills, profile.skillProfile, extraTerms);

    let updated: KitCv | null = null;
    if (field !== "skills") {
      updated = await aiRegenerateCvField(job, profile, cv, field, blockId, blocks, skillMatches);
      if (updated) {
        const errors = verifyCv(updated, blocks, { forbiddenSkills: job.missing });
        if (errors.length) updated = null;
      }
    }
    updated = updated ?? deterministicRegenerateCvField(job, profile, cv, field, blockId, blocks);

    const errors = verifyCv(updated, blocks, { forbiddenSkills: job.missing });
    if (errors.length) throw new KitError(factLockMessage(errors));
    return { section, cv: updated };
  }

  const cv = normalizeCv(kit.cv);
  const selected = cv.blocks.flatMap((cvBlock) => {
    const block = blocks.find((item) => item.id === cvBlock.blockId);
    return block ? [block] : [];
  });
  const copy = deterministicCopy(job, profile, cv, selected);

  let text: string;
  switch (section) {
    case "letter":
      text = copy.coverLetter;
      break;
    case "portfolio":
      text = copy.portfolioAngle;
      break;
    case "dm":
      text = copy.dm;
      break;
    case "followUp5":
      text = copy.followUp5;
      break;
    case "followUp12":
      text = copy.followUp12;
      break;
    default:
      throw new KitError("Unknown section.");
  }
  return { section, text };
}

export type ApplicationInput = {
  status?: string;
  appliedAt?: Date | null;
  applicationUrl?: string;
  applicationReference?: string;
  applicationMethod?: string;
  appliedKitId?: number | null;
  allowWithoutKit?: boolean;
};

export async function updateApplicationTracking(
  jobId: number,
  input: ApplicationInput,
): Promise<JobUI> {
  const job = await db.job.findUnique({
    where: { id: jobId },
    include: { kits: { orderBy: { version: "desc" } } },
  });
  if (!job) throw new KitError("Job not found.");

  const data: Record<string, unknown> = {};

  if (input.status !== undefined) data.status = input.status;
  if (input.appliedAt !== undefined) data.appliedAt = input.appliedAt;
  if (input.applicationUrl !== undefined) data.applicationUrl = input.applicationUrl.trim();
  if (input.applicationReference !== undefined) {
    data.applicationReference = input.applicationReference.trim();
  }
  if (input.applicationMethod !== undefined) {
    data.applicationMethod = input.applicationMethod.trim();
  }

  const alreadyApplied =
    !!job.appliedAt ||
    ["Applied", "Interview", "Follow-up", "Offer", "Rejected", "Ghosted"].includes(job.status);
  const becomingApplied =
    !alreadyApplied && (input.status === "Applied" || input.appliedAt instanceof Date);

  if (input.appliedKitId !== undefined) {
    if (input.appliedKitId === null) {
      data.appliedKitId = null;
    } else {
      const kit = job.kits.find((item) => item.id === input.appliedKitId);
      if (!kit) throw new KitError("That kit version does not belong to this job.");
      if (kit.status !== "Approved") {
        throw new KitError("Only an approved kit version can be linked to an application.");
      }
      data.appliedKitId = kit.id;
    }
  }

  if (becomingApplied && data.appliedKitId === undefined) {
    const approved = job.kits.find((kit) => kit.status === "Approved");
    if (approved) {
      data.appliedKitId = approved.id;
    } else if (!input.allowWithoutKit) {
      throw new KitError(
        "Approve a kit version before marking this job Applied, or explicitly choose Applied without a kit.",
      );
    }
  }
  if (becomingApplied && data.appliedKitId === null && !input.allowWithoutKit) {
    throw new KitError(
      "Approve a kit version before marking this job Applied, or explicitly choose Applied without a kit.",
    );
  }

  if (data.status === "Applied" && input.appliedAt === undefined && !job.appliedAt) {
    data.appliedAt = new Date();
  }

  if (!Object.keys(data).length) throw new KitError("Nothing to update.");

  await db.job.update({ where: { id: jobId }, data: data as Prisma.JobUpdateInput });
  const updated = await loadJobUIWithKits(jobId);
  if (!updated) throw new KitError("Job not found.");
  return updated;
}

/** Exact-version lookup used by the PDF route. Never falls back to latest. */
export async function getKitVersion(jobId: number, kitId: number) {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id: jobId }, include: { kits: true } }),
  ]);
  if (!job) return null;
  const kit = job.kits.find((item) => item.id === kitId);
  if (!kit) return null;
  const profile = toProfileUI(profileRow);
  return {
    job,
    kit,
    profile,
    cv: normalizeCv(kit.cv),
    analysis: normalizeAnalysis(kit.analysis),
    blocks: sourceBlocksFor(kit, profile),
  };
}
