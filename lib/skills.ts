import type {
  AdjacentSkill,
  ExperienceBlock,
  GrowthEntry,
  GrowthStatus,
  SkillEffort,
  SkillEntry,
  SkillLevel,
  SkillMatch,
  SkillProfile,
} from "./types";
import { llmConfig, chatJson } from "./llm";

export const SKILL_LEVELS: SkillLevel[] = ["novice", "intermediate", "advanced", "expert"];
export const GROWTH_STATUSES: GrowthStatus[] = ["learning", "ready-to-add", "learned"];

export const EMPTY_SKILL_PROFILE: SkillProfile = { skills: [], adjacent: [], growth: [] };

const MAX_LLM_GAPS = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))]
    : [];
}

export function normalizeSkill(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function uniqueSkills(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = value.trim();
    const key = normalizeSkill(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Profile parsing
// ---------------------------------------------------------------------------

/**
 * Parse the living skill profile. Accepts either the raw skill profile object
 * or a Profile.settings blob containing `skillProfile` — both shapes are safe.
 */
export function parseSkillProfile(value: unknown): SkillProfile {
  const raw = isRecord(value) && isRecord(value.skillProfile) ? value.skillProfile : value;
  if (!isRecord(raw)) return { skills: [], adjacent: [], growth: [] };

  const skills: SkillEntry[] = [];
  const seenSkills = new Set<string>();
  if (Array.isArray(raw.skills)) {
    for (const entry of raw.skills) {
      const skill = isRecord(entry) && typeof entry.skill === "string" ? entry.skill.trim() : "";
      if (!skill) continue;
      const key = normalizeSkill(skill);
      if (seenSkills.has(key)) continue;
      seenSkills.add(key);
      const level = SKILL_LEVELS.includes(entry.level as SkillLevel)
        ? (entry.level as SkillLevel)
        : "intermediate";
      skills.push({
        skill,
        level,
        evidence: asStringArray(isRecord(entry) ? entry.evidence : undefined),
        ...(isRecord(entry) && typeof entry.addedAt === "string" ? { addedAt: entry.addedAt } : {}),
      });
    }
  }

  const adjacent: AdjacentSkill[] = [];
  if (Array.isArray(raw.adjacent)) {
    for (const entry of raw.adjacent) {
      const skill = isRecord(entry) && typeof entry.skill === "string" ? entry.skill.trim() : "";
      if (!skill) continue;
      adjacent.push({
        skill,
        related: asStringArray(isRecord(entry) ? entry.related : undefined),
        ...(isRecord(entry) && typeof entry.note === "string" && entry.note.trim()
          ? { note: entry.note.trim() }
          : {}),
      });
    }
  }

  const growth: GrowthEntry[] = [];
  if (Array.isArray(raw.growth)) {
    for (const entry of raw.growth) {
      const skill = isRecord(entry) && typeof entry.skill === "string" ? entry.skill.trim() : "";
      if (!skill) continue;
      growth.push({
        skill,
        status: GROWTH_STATUSES.includes(entry.status as GrowthStatus)
          ? (entry.status as GrowthStatus)
          : "learning",
        since: isRecord(entry) && typeof entry.since === "string" ? entry.since : new Date().toISOString().slice(0, 10),
        ...(isRecord(entry) && typeof entry.note === "string" && entry.note.trim()
          ? { note: entry.note.trim() }
          : {}),
      });
    }
  }

  return { skills, adjacent, growth };
}

/** Merge the saved profile with skills derived from experience blocks. */
export function buildSkillEntries(profile: SkillProfile, blocks: ExperienceBlock[], flatSkills: string[]): SkillEntry[] {
  const bySkill = new Map(profile.skills.map((entry) => [normalizeSkill(entry.skill), entry]));
  const out: SkillEntry[] = [];

  for (const skill of uniqueSkills([...flatSkills, ...blocks.flatMap((block) => block.skills)])) {
    const saved = bySkill.get(normalizeSkill(skill));
    const evidence = blocks
      .filter(
        (block) =>
          block.skills.some((item) => normalizeSkill(item) === normalizeSkill(skill)) ||
          block.bullets.some((bullet) => bullet.toLowerCase().includes(skill.toLowerCase())),
      )
      .map((block) => block.id);
    out.push({
      skill,
      level: saved?.level ?? "intermediate",
      evidence: uniqueSkills([...(saved?.evidence ?? []), ...evidence]),
      ...(saved?.addedAt ? { addedAt: saved.addedAt } : {}),
    });
  }

  return out;
}

/** Store the skill profile inside the existing settings JSON without dropping other keys. */
export function withSkillProfile(current: unknown, profile: SkillProfile): Record<string, unknown> {
  const base = isRecord(current) ? current : {};
  return { ...base, skillProfile: profile };
}

/** Preserve non-hunt keys (like skillProfile) when hunt settings are updated. */
export function withHuntSettings(current: unknown, hunt: Record<string, unknown>): Record<string, unknown> {
  const base = isRecord(current) ? current : {};
  return { ...base, ...hunt };
}

// ---------------------------------------------------------------------------
// Curated adjacency graph. `effort` describes how quick the jump is from a
// related skill you already have to this one.
// ---------------------------------------------------------------------------

export type SkillAdjacency = { related: string[]; effort: Exclude<SkillEffort, "none"> };

export const SKILL_ADJACENCY: Record<string, SkillAdjacency> = {
  // Frontend
  react: { related: ["next.js", "remix", "vue", "angular", "svelte", "javascript", "typescript"], effort: "quick" },
  "next.js": { related: ["react", "remix", "node.js", "typescript", "tailwind"], effort: "quick" },
  vue: { related: ["react", "angular", "svelte", "javascript"], effort: "moderate" },
  angular: { related: ["react", "vue", "typescript"], effort: "moderate" },
  svelte: { related: ["react", "vue", "javascript"], effort: "moderate" },
  javascript: { related: ["typescript", "react", "node.js"], effort: "quick" },
  typescript: { related: ["javascript", "react", "node.js"], effort: "quick" },
  html: { related: ["css", "javascript"], effort: "quick" },
  css: { related: ["html", "tailwind", "figma"], effort: "quick" },
  tailwind: { related: ["css", "react", "next.js"], effort: "quick" },
  redux: { related: ["react", "javascript"], effort: "quick" },
  graphql: { related: ["rest", "api", "node.js", "react"], effort: "moderate" },
  figma: { related: ["ui/ux", "css", "prototyping"], effort: "quick" },

  // Backend
  "node.js": { related: ["javascript", "typescript", "express", "next.js"], effort: "quick" },
  node: { related: ["javascript", "typescript", "express"], effort: "quick" },
  express: { related: ["node.js", "javascript", "rest", "api"], effort: "quick" },
  python: { related: ["django", "flask", "pandas", "data analysis"], effort: "moderate" },
  django: { related: ["python", "flask", "rest"], effort: "quick" },
  flask: { related: ["python", "django", "rest"], effort: "quick" },
  java: { related: ["spring", "kotlin", "c#"], effort: "moderate" },
  spring: { related: ["java", "kotlin"], effort: "moderate" },
  kotlin: { related: ["java", "spring", "swift"], effort: "moderate" },
  swift: { related: ["kotlin", "objective-c"], effort: "moderate" },
  php: { related: ["laravel", "javascript"], effort: "moderate" },
  laravel: { related: ["php", "rest"], effort: "quick" },
  ruby: { related: ["rails", "python"], effort: "moderate" },
  rails: { related: ["ruby", "rest"], effort: "quick" },
  rust: { related: ["golang", "c#"], effort: "stretch" },
  golang: { related: ["rust", "java", "c#"], effort: "moderate" },
  "c#": { related: [".net", "java", "typescript"], effort: "moderate" },
  ".net": { related: ["c#", "java"], effort: "moderate" },
  sql: { related: ["postgresql", "mysql", "data analysis"], effort: "quick" },
  postgres: { related: ["postgresql", "mysql", "sql", "prisma"], effort: "quick" },
  postgresql: { related: ["postgres", "mysql", "sql", "prisma"], effort: "quick" },
  mysql: { related: ["postgresql", "postgres", "sql"], effort: "quick" },
  mongodb: { related: ["redis", "postgresql", "sql"], effort: "moderate" },
  redis: { related: ["mongodb", "postgresql"], effort: "quick" },
  prisma: { related: ["postgresql", "typescript", "sql"], effort: "quick" },
  rest: { related: ["api", "graphql", "express"], effort: "quick" },
  api: { related: ["rest", "graphql", "node.js"], effort: "quick" },
  microservices: { related: ["api", "docker", "kubernetes"], effort: "moderate" },

  // DevOps / cloud
  docker: { related: ["kubernetes", "ci/cd", "linux"], effort: "quick" },
  kubernetes: { related: ["docker", "terraform", "aws", "ci/cd"], effort: "moderate" },
  terraform: { related: ["aws", "gcp", "azure", "kubernetes"], effort: "moderate" },
  ansible: { related: ["terraform", "linux", "docker"], effort: "moderate" },
  aws: { related: ["gcp", "azure", "terraform", "kubernetes"], effort: "moderate" },
  gcp: { related: ["aws", "azure", "terraform"], effort: "moderate" },
  azure: { related: ["aws", "gcp", "terraform"], effort: "moderate" },
  "ci/cd": { related: ["github actions", "gitlab", "jenkins", "docker"], effort: "quick" },
  "github actions": { related: ["ci/cd", "gitlab", "jenkins"], effort: "quick" },
  gitlab: { related: ["github actions", "ci/cd", "jenkins"], effort: "quick" },
  jenkins: { related: ["ci/cd", "github actions", "gitlab"], effort: "quick" },
  linux: { related: ["docker", "nginx", "ansible"], effort: "quick" },
  nginx: { related: ["linux", "docker", "api"], effort: "quick" },

  // Data / AI
  "machine learning": { related: ["python", "pandas", "tensorflow", "pytorch", "data analysis"], effort: "stretch" },
  llm: { related: ["openai", "mcp", "prompt engineering", "python"], effort: "quick" },
  openai: { related: ["llm", "mcp", "prompt engineering"], effort: "quick" },
  mcp: { related: ["llm", "openai", "api", "typescript"], effort: "quick" },
  langchain: { related: ["llm", "openai", "python"], effort: "quick" },
  "prompt engineering": { related: ["llm", "openai", "mcp"], effort: "quick" },
  "data analysis": { related: ["sql", "python", "pandas", "excel"], effort: "quick" },
  pandas: { related: ["python", "numpy", "data analysis"], effort: "quick" },
  numpy: { related: ["python", "pandas", "data analysis"], effort: "quick" },
  tensorflow: { related: ["pytorch", "machine learning", "python"], effort: "moderate" },
  pytorch: { related: ["tensorflow", "machine learning", "python"], effort: "moderate" },
  excel: { related: ["data analysis", "sql"], effort: "quick" },

  // Product / project / delivery
  agile: { related: ["scrum", "kanban", "jira", "sprint planning", "project management"], effort: "quick" },
  scrum: { related: ["agile", "kanban", "jira", "sprint planning"], effort: "quick" },
  kanban: { related: ["agile", "scrum", "jira"], effort: "quick" },
  jira: { related: ["confluence", "agile", "scrum", "kanban"], effort: "quick" },
  confluence: { related: ["jira", "documentation"], effort: "quick" },
  roadmap: { related: ["product management", "project management", "okr", "stakeholder management"], effort: "quick" },
  "stakeholder management": { related: ["communication", "cross-functional", "roadmap", "leadership"], effort: "quick" },
  stakeholder: { related: ["stakeholder management", "communication", "cross-functional"], effort: "quick" },
  "project management": { related: ["program management", "agile", "scrum", "roadmap", "risk management"], effort: "quick" },
  "program management": { related: ["project management", "portfolio management", "roadmap"], effort: "quick" },
  "product management": { related: ["roadmap", "okr", "stakeholder management", "product strategy"], effort: "moderate" },
  "product strategy": { related: ["product management", "roadmap", "okr"], effort: "moderate" },
  okr: { related: ["kpi", "roadmap", "product management"], effort: "quick" },
  kpi: { related: ["okr", "data analysis", "reporting"], effort: "quick" },
  reporting: { related: ["data analysis", "kpi", "excel", "sql"], effort: "quick" },
  "risk management": { related: ["project management", "program management", "compliance"], effort: "quick" },
  "cross-functional": { related: ["stakeholder management", "communication", "leadership"], effort: "quick" },
  leadership: { related: ["mentoring", "stakeholder management", "cross-functional"], effort: "quick" },
  mentoring: { related: ["leadership", "coaching"], effort: "quick" },
  coaching: { related: ["mentoring", "leadership"], effort: "quick" },
  "budget management": { related: ["project management", "vendor management", "p&l"], effort: "moderate" },
  "vendor management": { related: ["budget management", "stakeholder management"], effort: "quick" },
  "change management": { related: ["project management", "stakeholder management", "communication"], effort: "moderate" },
  "p&l": { related: ["budget management", "reporting"], effort: "moderate" },
  communication: { related: ["stakeholder management", "documentation", "leadership"], effort: "quick" },
  documentation: { related: ["confluence", "communication"], effort: "quick" },

  // QA
  qa: { related: ["testing", "cypress", "playwright", "selenium"], effort: "quick" },
  testing: { related: ["qa", "cypress", "playwright", "selenium"], effort: "quick" },
  cypress: { related: ["playwright", "selenium", "testing", "javascript"], effort: "quick" },
  playwright: { related: ["cypress", "selenium", "testing", "typescript"], effort: "quick" },
  selenium: { related: ["cypress", "playwright", "testing"], effort: "moderate" },

  // CRM / marketing / healthcare / security
  salesforce: { related: ["hubspot", "crm"], effort: "moderate" },
  hubspot: { related: ["salesforce", "crm"], effort: "quick" },
  crm: { related: ["salesforce", "hubspot"], effort: "quick" },
  sap: { related: ["oracle", "erp"], effort: "stretch" },
  oracle: { related: ["sap", "sql"], effort: "moderate" },
  seo: { related: ["content marketing", "analytics"], effort: "quick" },
  "content marketing": { related: ["seo", "copywriting"], effort: "quick" },
  fhir: { related: ["hl7", "healthcare", "api"], effort: "moderate" },
  hl7: { related: ["fhir", "healthcare"], effort: "moderate" },
  healthcare: { related: ["fhir", "hl7", "emr"], effort: "moderate" },
  emr: { related: ["ehr", "healthcare"], effort: "quick" },
  ehr: { related: ["emr", "healthcare"], effort: "quick" },
  soc2: { related: ["gdpr", "iso 27001", "compliance", "security"], effort: "moderate" },
  gdpr: { related: ["soc2", "iso 27001", "compliance", "security"], effort: "quick" },
  "iso 27001": { related: ["soc2", "gdpr", "compliance"], effort: "moderate" },
  compliance: { related: ["soc2", "gdpr", "risk management"], effort: "quick" },
  security: { related: ["soc2", "gdpr", "compliance"], effort: "moderate" },
  "ui/ux": { related: ["figma", "prototyping", "css"], effort: "quick" },
  prototyping: { related: ["figma", "ui/ux"], effort: "quick" },
};

const SKILL_ALIASES: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  node: "node.js",
  nodejs: "node.js",
  postgres: "postgresql",
  psql: "postgresql",
  k8s: "kubernetes",
  ml: "machine learning",
  ai: "machine learning",
  "ci cd": "ci/cd",
  cicd: "ci/cd",
  "github action": "github actions",
  "user experience": "ui/ux",
  ux: "ui/ux",
  ui: "ui/ux",
};

function canonical(value: string): string {
  const key = normalizeSkill(value);
  return SKILL_ALIASES[key] ?? key;
}

/** Word-boundary match that tolerates punctuation-heavy skills (c#, next.js, ci/cd). */
export function containsSkill(text: string, term: string): boolean {
  const candidates = [term, canonical(term)];
  const seen = new Set(candidates.map((value) => value.toLowerCase()));
  for (const value of seen) {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9+#.])${escaped}([^a-z0-9+#.]|$)`, "i").test(text)) return true;
  }
  return false;
}

/** Related skills from the curated graph, in both directions. */
export function relatedSkillsFor(term: string): { related: string[]; effort: Exclude<SkillEffort, "none"> } {
  const key = canonical(term);
  const direct = SKILL_ADJACENCY[key];
  const related = new Set<string>();
  let effort: Exclude<SkillEffort, "none"> = "moderate";

  if (direct) {
    for (const item of direct.related) related.add(canonical(item));
    effort = direct.effort;
  }

  for (const [neighbor, entry] of Object.entries(SKILL_ADJACENCY)) {
    if (canonical(neighbor) === key) continue;
    if (entry.related.some((item) => canonical(item) === key)) {
      related.add(canonical(neighbor));
      for (const item of entry.related) {
        if (canonical(item) !== key) related.add(canonical(item));
      }
      if (effort === "moderate") effort = entry.effort;
    }
  }

  related.delete(key);
  return { related: [...related], effort };
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

function profileSkillSet(profileSkills: string[], skillProfile: SkillProfile): Set<string> {
  const set = new Set(profileSkills.map(canonical));
  for (const entry of skillProfile.skills) set.add(canonical(entry.skill));
  for (const entry of skillProfile.growth) {
    if (entry.status === "learned") set.add(canonical(entry.skill));
  }
  return set;
}

export function classifySkillMatch(
  term: string,
  profileSkills: string[],
  skillProfile: SkillProfile = EMPTY_SKILL_PROFILE,
): SkillMatch {
  const wanted = canonical(term);
  const have = profileSkillSet(profileSkills, skillProfile);

  if (have.has(wanted)) {
    return {
      skill: term,
      kind: "matched",
      related: [],
      effort: "none",
      learnable: false,
      reason: "Already a real fact in your master profile.",
    };
  }

  // Explicit user-authored adjacency always wins: it is the user's own claim.
  const explicitRelated = new Set<string>();
  for (const entry of skillProfile.adjacent) {
    const anchor = canonical(entry.skill);
    const related = entry.related.map(canonical);
    if (anchor === wanted) {
      for (const item of related) if (have.has(item)) explicitRelated.add(item);
    } else if (related.includes(wanted) && have.has(anchor)) {
      explicitRelated.add(anchor);
    }
  }
  if (explicitRelated.size) {
    return {
      skill: term,
      kind: "adjacent",
      related: [...explicitRelated],
      effort: "quick",
      learnable: true,
      reason: `You already work with ${[...explicitRelated].join(", ")} — use that as transferable evidence.`,
    };
  }

  const { related, effort } = relatedSkillsFor(wanted);
  const relatedHave = related.filter((item) => have.has(item));
  if (relatedHave.length) {
    return {
      skill: term,
      kind: "adjacent",
      related: relatedHave,
      effort,
      learnable: effort === "quick",
      reason: `Close to ${relatedHave.join(", ")} in your profile — frame the transferable work honestly.`,
    };
  }

  const growth = skillProfile.growth.find((entry) => canonical(entry.skill) === wanted);
  if (growth) {
    return {
      skill: term,
      kind: "gap",
      related: [],
      effort: growth.status === "ready-to-add" ? "quick" : "moderate",
      learnable: growth.status !== "learned",
      reason:
        growth.status === "learning"
          ? "You are already learning this — mention it as in-progress, never as experience."
          : "You marked this as ready to add — it is a realistic quick win.",
    };
  }

  return {
    skill: term,
    kind: "gap",
    related: [],
    effort: "stretch",
    learnable: false,
    reason: "Not close to anything verified in your profile yet — treat it as a real gap.",
  };
}

/**
 * Classify every relevant term in a JD. Scans the curated graph, the profile's
 * own skills, explicit adjacency, and any extra terms (stored keywords/gaps).
 */
export function classifyJobSkills(
  jdText: string,
  profileSkills: string[],
  skillProfile: SkillProfile = EMPTY_SKILL_PROFILE,
  extraTerms: string[] = [],
): SkillMatch[] {
  const candidates = new Map<string, string>();
  const add = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    const key = canonical(clean);
    if (!candidates.has(key)) candidates.set(key, clean);
  };

  for (const term of extraTerms) add(term);
  for (const key of Object.keys(SKILL_ADJACENCY)) {
    if (containsSkill(jdText, key)) add(key);
  }
  for (const skill of profileSkills) {
    if (containsSkill(jdText, skill)) add(skill);
  }
  for (const entry of skillProfile.skills) {
    if (containsSkill(jdText, entry.skill)) add(entry.skill);
  }
  for (const entry of skillProfile.adjacent) {
    if (containsSkill(jdText, entry.skill)) add(entry.skill);
    for (const related of entry.related) {
      if (containsSkill(jdText, related)) add(related);
    }
  }
  for (const entry of skillProfile.growth) {
    if (containsSkill(jdText, entry.skill)) add(entry.skill);
  }

  const explicit = new Set(extraTerms.map(canonical));
  const matches: SkillMatch[] = [];
  for (const [key, term] of candidates) {
    const match = classifySkillMatch(term, profileSkills, skillProfile);
    // Only surface gaps that were explicitly stored as gaps/keywords; the graph
    // scan is for finding matched/adjacent skills, not for inventing new gaps.
    if (match.kind === "gap" && !explicit.has(key) && !skillProfile.growth.some((g) => canonical(g.skill) === key)) {
      continue;
    }
    matches.push(match);
  }

  return matches.sort((a, b) => {
    const rank = { matched: 0, adjacent: 1, gap: 2 } as const;
    return rank[a.kind] - rank[b.kind] || a.skill.localeCompare(b.skill);
  });
}

// ---------------------------------------------------------------------------
// Optional LLM fallback for terms the curated graph does not know
// ---------------------------------------------------------------------------

type LlmAdjacency = {
  skills?: {
    skill?: unknown;
    related?: unknown;
    effort?: unknown;
    learnable?: unknown;
    reason?: unknown;
  }[];
};

/**
 * Ask the configured LLM to relate only the remaining gap terms to the user's
 * real skills. The LLM may never promote a gap to "adjacent" unless it names a
 * skill the user actually has — this keeps the fact-lock promise intact.
 */
export async function enrichSkillMatches(
  jdText: string,
  profileSkills: string[],
  skillProfile: SkillProfile = EMPTY_SKILL_PROFILE,
  extraTerms: string[] = [],
): Promise<SkillMatch[]> {
  const base = classifyJobSkills(jdText, profileSkills, skillProfile, extraTerms);
  if (!llmConfig()) return base;

  const gapTerms = base.filter((match) => match.kind === "gap").map((match) => match.skill).slice(0, MAX_LLM_GAPS);
  if (!gapTerms.length) return base;

  const have = [...profileSkillSet(profileSkills, skillProfile)];
  if (!have.length) return base;

  const system = [
    "You are a conservative skill-adjacency classifier.",
    "Return one JSON object and nothing else.",
    "Only relate a job skill to skills the candidate actually has. Never invent a skill.",
    "kind = 'adjacent' only when the candidate's real skill transfers credibly; otherwise 'gap'.",
    "effort is 'quick' (days), 'moderate' (weeks), or 'stretch' (months).",
    'JSON shape: {"skills":[{"skill":string,"related":string[],"effort":"quick"|"moderate"|"stretch","learnable":boolean,"reason":string}]}',
  ].join("\n");

  const user = JSON.stringify(
    {
      candidateSkills: have,
      jobSkills: gapTerms,
      jdExcerpt: jdText.slice(0, 6_000),
    },
    null,
    2,
  );

  let parsed: LlmAdjacency;
  try {
    parsed = (
      await chatJson(system, user, {
        validate: (data) => {
          const candidate = data as LlmAdjacency;
          if (!candidate || !Array.isArray(candidate.skills)) {
            throw new Error("invalid skill adjacency shape");
          }
        },
      })
    ).data as LlmAdjacency;
  } catch {
    return base;
  }

  if (!parsed || !Array.isArray(parsed.skills)) return base;

  const haveSet = new Set(have);
  const bySkill = new Map(base.map((match) => [canonical(match.skill), match]));

  for (const entry of parsed.skills) {
    if (!entry || typeof entry.skill !== "string") continue;
    const key = canonical(entry.skill);
    const target = bySkill.get(key);
    if (!target || target.kind !== "gap") continue;

    const related = asStringArray(entry.related)
      .map(canonical)
      .filter((item) => haveSet.has(item));
    if (!related.length) continue;

    const effort: Exclude<SkillEffort, "none"> =
      entry.effort === "quick" || entry.effort === "moderate" || entry.effort === "stretch"
        ? entry.effort
        : "moderate";
    const learnable = entry.learnable === true || effort === "quick";
    const reason =
      typeof entry.reason === "string" && entry.reason.trim()
        ? entry.reason.trim()
        : `Related to ${related.join(", ")} in your profile.`;

    target.kind = "adjacent";
    target.related = related;
    target.effort = effort;
    target.learnable = learnable;
    target.reason = reason;
  }

  return [...bySkill.values()].sort((a, b) => {
    const rank = { matched: 0, adjacent: 1, gap: 2 } as const;
    return rank[a.kind] - rank[b.kind] || a.skill.localeCompare(b.skill);
  });
}

/** Convenience for the Growth panel and master-profile editor. */
export function growthStatusFor(skill: string, skillProfile: SkillProfile): GrowthStatus | null {
  const key = canonical(skill);
  return skillProfile.growth.find((entry) => canonical(entry.skill) === key)?.status ?? null;
}
