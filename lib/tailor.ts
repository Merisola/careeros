import { Prisma, type Job, type Kit, type Profile } from "@prisma/client";
import { z } from "zod";
import { db, getProfile } from "./db";
import { factLockMessage, verifyCv } from "./guardrails";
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
  KitUI,
  ProfileUI,
} from "./types";
import { formatBlockPeriod, normalizeAnalysis, normalizeBlocks, normalizeCv, toJobUI, toKitUI, toProfileUI } from "./ui";

type JobWithKits = Job & { kits: Kit[] };

export class KitError extends Error {}

const MAX_BLOCKS = 4;
const MAX_BULLETS = 4;
const MAX_SKILLS = 18;

const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

const asText = (value: string | null | undefined) => (value ?? "").toLowerCase();

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function profileTerms(job: Job): string[] {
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

function buildSkills(job: Job, profile: ProfileUI, blocks: ExperienceBlock[]): string[] {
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
}): KitAnalysis {
  const sources = buildSources(input.cv, input.profile.experienceBlocks);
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

function draftKit(job: Job, profile: ProfileUI) {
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
    warnings.push(`The CV does not claim these missing qualifications: ${job.missing.join(", ")}.`);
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

function llmConfig() {
  const apiKey = process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY;
  if (!apiKey || process.env.LLM_DISABLED === "1" || process.env.LLM_MODE === "off") return null;
  return {
    apiKey,
    base: (process.env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    model: process.env.LLM_MODEL ?? "gpt-4o-mini",
  };
}

async function chatJson(system: string, user: string): Promise<unknown> {
  const config = llmConfig();
  if (!config) throw new KitError("AI tailoring is not configured.");

  const response = await fetch(`${config.base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(50_000),
  });

  if (!response.ok) {
    throw new KitError(`AI tailoring failed (${response.status}).`);
  }

  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = payload.choices?.[0]?.message?.content ?? "";
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new KitError("AI tailoring returned invalid JSON.");
  }
}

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

  const forbidden = job.missing;
  const summary = (parsed.summary ?? "").trim();
  const summaryAllowed = `${profile.summary} ${profile.baseCv} ${profile.experienceBlocks
    .flatMap((block) => [block.summary, ...block.bullets])
    .join(" ")}`.toLowerCase();
  const summaryNumbers = summary.match(/\d[\d,.]*%?/g) ?? [];
  const summaryDates = summary.match(/\b(?:19|20)\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi) ?? [];
  const summaryUnsupported =
    summaryNumbers.some((value) => !summaryAllowed.includes(value.toLowerCase())) ||
    summaryDates.some((value) => !summaryAllowed.includes(value.toLowerCase())) ||
    forbidden.some((skill) => summary.toLowerCase().includes(skill.toLowerCase()) && !summaryAllowed.includes(skill.toLowerCase()));

  const warnings = [...(parsed.warnings ?? [])];
  if (summary && summaryUnsupported) {
    warnings.push("AI summary contained unsupported numbers, dates, or missing qualifications; used the profile summary instead.");
  }

  const cv: KitCv = {
    name: profile.name,
    contact: profile.contact,
    site: profile.site,
    education: profile.education,
    headline: (parsed.headline ?? "").trim() || [job.title, profile.headline].filter(Boolean).join(" • "),
    summary: summary && !summaryUnsupported ? summary : profile.summary,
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

async function aiDraft(job: Job, profile: ProfileUI): Promise<{
  cv: KitCv;
  analysis: KitAnalysis;
  coverLetter: string;
  portfolioAngle: string;
  dm: string;
  followUp5: string;
  followUp12: string;
}> {
  const system = [
    "You are CareerOS, a strict CV tailoring engine.",
    "Return one JSON object and nothing else.",
    "Rules:",
    "- Only use blockId values from the supplied profile.",
    "- Every bullet must include the exact src index of the source bullet it rewrites.",
    "- Rephrase for relevance, but never add numbers, dates, employers, titles, technologies, or responsibilities that are not in that source bullet or the role's skills/summary.",
    "- Never claim a missing qualification.",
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
    },
    null,
    2,
  );

  let retries = 0;
  let lastErrors: string[] = [];
  let prompt = user;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const raw = await chatJson(system, prompt);
    const result = sanitizeAiResult(raw, job, profile);
    const errors = verifyCv(result.cv, profile.experienceBlocks, { forbiddenSkills: job.missing });

    if (!errors.length) {
      const analysis = buildAnalysis({
        job,
        profile,
        cv: result.cv,
        mode: "ai",
        selected: result.selected,
        omitted: result.omitted,
        warnings: result.warnings,
        passed: true,
        retries,
        verifier: "deterministic",
      });
      return { cv: result.cv, analysis, ...result.copy };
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
): Promise<{ job: JobUI; kit: KitUI }> {
  const [profileRow, job] = await Promise.all([
    getProfile(),
    db.job.findUnique({ where: { id: jobId }, include: { kits: { orderBy: { version: "desc" } } } }),
  ]);
  if (!job) throw new KitError("Job not found.");
  if (job.isDemo) throw new KitError("Demo jobs cannot be tailored.");

  const profile = toProfileUI(profileRow);
  const wantsAi = options.mode !== "draft" && !!llmConfig();
  let generated: Awaited<ReturnType<typeof aiDraft>> | ReturnType<typeof draftKit>;
  let mode = "draft";

  if (wantsAi) {
    try {
      generated = await aiDraft(job, profile);
      mode = "ai";
    } catch (error) {
      const fallback = draftKit(job, profile);
      fallback.analysis.warnings = unique([
        ...fallback.analysis.warnings,
        `AI tailoring was unavailable (${error instanceof Error ? error.message : "unknown error"}). Used the deterministic draft instead.`,
      ]);
      generated = fallback;
    }
  } else {
    generated = draftKit(job, profile);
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
  return { job: updated, kit: toKitUI(kit) };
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
): Promise<JobUI> {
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

  const version = nextVersion(job.kits);
  const trimmed = {
    coverLetter: (edits.coverLetter ?? base?.coverLetter ?? "").trim(),
    portfolioAngle: (edits.portfolioAngle ?? base?.portfolioAngle ?? "").trim(),
    dm: (edits.dm ?? base?.dm ?? "").trim(),
    followUp5: (edits.followUp5 ?? base?.followUp5 ?? "").trim(),
    followUp12: (edits.followUp12 ?? base?.followUp12 ?? "").trim(),
  };
  const cvEdited = !!edits.cv;

  const analysis: KitAnalysis = baseAnalysis
    ? {
        ...baseAnalysis,
        inheritedFrom: base
          ? { kitId: base.id, version: base.version, status: base.status === "Approved" ? "Approved" : "Draft" }
          : undefined,
        diff: base ? diffKit(base, trimmed) : undefined,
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
  return updated;
}

/**
 * Regenerate a single kit section without saving. Returns fresh deterministic
 * content (the CV, or one text asset) that the studio shows for review before
 * the user saves it as a new draft version.
 */
export async function regenerateKitSection(
  jobId: number,
  kitId: number,
  section: KitSection,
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
