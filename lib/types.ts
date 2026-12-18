import type { HuntSettings } from "./settings";
import type { LocationScope } from "./eligibility";

export type PortfolioLink = {
  id: string;
  title: string;
  url: string;
  stack: string[];
  pitch: string;
};

export type JobSite = {
  id: string;
  title: string;
  url: string;
};

export type VerificationStatus = "verified" | "needs-review" | "unverified";

// ---------------------------------------------------------------------------
// Living skill profile: depth, adjacent skills, and everyday growth.
// ---------------------------------------------------------------------------

export type SkillLevel = "novice" | "intermediate" | "advanced" | "expert";

/** A skill with a proficiency level and evidence (master block ids). */
export type SkillEntry = {
  skill: string;
  level: SkillLevel;
  evidence: string[];
  addedAt?: string;
};

/** "I also know X, which is close to Y" — makes related claims real facts. */
export type AdjacentSkill = {
  skill: string;
  related: string[];
  note?: string;
};

export type GrowthStatus = "learning" | "ready-to-add" | "learned";

/** The everyday-upgrading log. */
export type GrowthEntry = {
  skill: string;
  status: GrowthStatus;
  since: string;
  note?: string;
};

export type SkillProfile = {
  skills: SkillEntry[];
  adjacent: AdjacentSkill[];
  growth: GrowthEntry[];
};

export type SkillEffort = "none" | "quick" | "moderate" | "stretch";

/**
 * How one JD term maps to the master profile.
 * - matched:  you already have it
 * - adjacent: you have a related skill; the CV may lead with that evidence
 * - gap:      not close to anything you have
 * `learnable` marks adjacent terms that are quick wins worth learning.
 */
export type SkillMatch = {
  skill: string;
  kind: "matched" | "adjacent" | "gap";
  related: string[];
  effort: SkillEffort;
  learnable: boolean;
  reason: string;
};

/**
 * One real role or project. Multiple achievements belong in `bullets`; never
 * create one block per bullet. Legacy blocks ({ role, org, period, tags }) are
 * normalised into this shape when read.
 */
export type ExperienceBlock = {
  id: string;
  employer: string;
  title: string;
  employmentType: string;
  startDate: string;
  endDate: string | null;
  location: string;
  summary: string;
  bullets: string[];
  skills: string[];
  source: string;
  verification: VerificationStatus;
  /** Legacy free-text period, kept for display when start/end are absent. */
  period?: string;
  /** Ids of duplicate positions that were merged into this one. */
  mergedFrom?: string[];
};

export type ProfileUI = {
  handle: string;
  name: string;
  headline: string;
  contact: string;
  site: string;
  summary: string;
  education: string;
  workModePreference: string;
  targetCompensation: string;
  portfolioLinks: PortfolioLink[];
  /** Job-hunt sites for the Boards view (resolved: defaults when never customised). */
  jobSites: JobSite[];
  experienceBlocks: ExperienceBlock[];
  /** Depth, adjacency and the growth log (stored in Profile.settings.skillProfile). */
  skillProfile: SkillProfile;
  baseCv: string;
  cvFormat: string;
  skills: string[];
  settings: HuntSettings;
  mcpSecret: string;
  updatedAt: string;
};

export type KitBullet = { text: string; src: number };
export type KitCvBlock = { blockId: string; bullets: KitBullet[] };

/**
 * A CV that has already been resolved against the master profile: every block
 * carries its own heading, period and bullet text. This is what the PDF
 * renderer receives — the renderer never decides employment history, it only
 * presents an already-structured CV.
 */
export type MaterializedCvBlock = {
  title: string;
  employer: string;
  period: string;
  location: string;
  summary: string;
  bullets: string[];
};

export type MaterializedCv = {
  name?: string;
  contact?: string;
  site?: string;
  education?: string;
  headline?: string;
  summary?: string;
  skills?: string[];
  sectionOrder?: string[];
  blocks: MaterializedCvBlock[];
};

/**
 * A single regenerable kit asset. The granular CV fields (`headline`,
 * `summary`, `skills`, `block`) regenerate just that piece of the CV instead of
 * the whole document, so a small tweak never costs a full-kit AI call.
 */
export type KitSection =
  | "cv"
  | "headline"
  | "summary"
  | "skills"
  | "block"
  | "letter"
  | "portfolio"
  | "dm"
  | "followUp5"
  | "followUp12";

/**
 * A self-contained CV snapshot. The header/education/section order are stored
 * here so an old kit never changes when the profile is edited later.
 */
export type KitCv = {
  name?: string;
  contact?: string;
  site?: string;
  education?: string;
  headline?: string;
  summary?: string;
  skills?: string[];
  sectionOrder?: string[];
  blocks: KitCvBlock[];
};

export type KitSource = {
  blockId: string;
  src: number;
  text: string;
  sourceText: string;
  employer: string;
  title: string;
  period: string;
  verification: VerificationStatus;
};

export type KitBlockReason = {
  blockId: string;
  employer: string;
  title: string;
  reason: string;
};

export type KitDiffEntry = {
  field: string;
  before: string;
  after: string;
};

/**
 * A real before/after change measured against the Master Profile — the same
 * profile the CV was generated from. `reasons` ties each change back to the JD.
 */
export type KitTextChange = {
  id: string;
  kind: "headline" | "summary" | "skills" | "bullet";
  label: string;
  before: string;
  after: string;
  reasons: string[];
};

export type KitAnalysis = {
  generatedAt?: string;
  generationMode?: string;
  matchedSkills: string[];
  missingQualifications: string[];
  selectedBlocks: KitBlockReason[];
  omittedBlocks: KitBlockReason[];
  sources: KitSource[];
  warnings: string[];
  factLock?: {
    passed: boolean;
    retries: number;
    verifier: string;
  };
  sourceBlocks?: ExperienceBlock[];
  profileUpdatedAt?: string;
  approvedSnapshotAt?: string;
  /** The version this draft was created from (approved versions stay intact). */
  inheritedFrom?: {
    kitId: number;
    version: number;
    status: KitStatus;
  };
  /** Human-readable field differences against the inherited version. */
  diff?: KitDiffEntry[];
  /** Before/after diff against the Master Profile, with JD-driven reasons. */
  changes?: KitTextChange[];
  /** Exact / adjacent / learnable / gap classification for this JD. */
  skillMatches?: SkillMatch[];
  /** Fit score of the tailored CV (matched = full, adjacent = partial, gaps = against). */
  tailoredFitScore?: number | null;
};

export type KitStatus = "Draft" | "Approved";

export type KitUI = {
  id: number;
  version: number;
  status: KitStatus;
  generationMode: string;
  approvedAt: string | null;
  warnings: string[];
  analysis: KitAnalysis;
  cv: KitCv;
  coverLetter: string;
  portfolioAngle: string;
  dm: string;
  followUp5: string;
  followUp12: string;
  createdAt: string;
};

export type JobUI = {
  id: number;
  role: string;
  company: string;
  workMode: string;
  salary: string;
  status: string;
  appliedAt: string | null;
  createdAt: string;
  daysSinceApplied: number;
  followUpDue: boolean;
  fitScore: number | null;
  url: string;
  matchedSkills: string[];
  missingSkills: string[];
  /** Exact / adjacent / learnable / gap classification for this JD. */
  skillMatches: SkillMatch[];
  adjacentSkills: string[];
  learnableSkills: string[];
  jdSummary: string;
  jdText: string;
  latestKit: KitUI | null;
  kits: KitUI[];
  appliedKitId: number | null;
  appliedKitVersion: number | null;
  applicationUrl: string;
  applicationReference: string;
  applicationMethod: string;
  draftCv: KitCv;

  // Career Brain additions
  contact: string;
  deadline: string | null;
  payUsdMonth: number | null;
  tzGapHours: number | null;
  hiresEthiopia: boolean | null;
  contractType: string | null;
  location: string;
  locationCountry: string;
  locationScope: LocationScope | null;
  offersRelocation: boolean | null;
  seniority: string;
  notes: string;
  needsReview: boolean;
  source: string;
  isDemo: boolean;
  archivedAt: string | null;
  archivedReason: string;
  /** True when the deadline is before today in Addis Ababa. */
  expired: boolean;
  extraction: unknown;
  dealbreakers: string[];
  unknowns: string[];
  blocked: boolean;
};

export type ApiTokenUI = {
  id: number;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type ProgressUI = {
  weeklyGoal: number;
  appliedThisWeek: number;
  remaining: number;
  activePipeline: number;
  followUpsDue: number;
  interviews: number;
  byStatus: Record<string, number>;
  generatedAt: string;
};

export type McpToolMeta = {
  name: string;
  description: string;
  inputSchema: unknown;
};

export type ToastTone = "indigo" | "amber" | "green" | "red";

export type AppearanceSettings = {
  compact: boolean;
  showDemo: boolean;
  reduceMotion: boolean;
};

export type TodayMeta = {
  weekday: string;
  date: string;
  ethiopian: string;
  hour: number;
};

export type ViewName = "vault" | "bridge" | "studio" | "brain" | "mcp";

export type CareerBrainView =
  | "today"
  | "pipeline"
  | "add"
  | "profile"
  | "plan"
  | "settings";

export type PomodoroUI = {
  seconds: number;
  running: boolean;
  sessions: number;
  kits: number;
  complete: boolean;
  summary: string;
};
