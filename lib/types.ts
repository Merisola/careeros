import type { HuntSettings } from "./settings";

export type PortfolioLink = {
  id: string;
  title: string;
  url: string;
  stack: string[];
  pitch: string;
};

export type VerificationStatus = "verified" | "needs-review" | "unverified";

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
  experienceBlocks: ExperienceBlock[];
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

/** A single regenerable kit asset. */
export type KitSection = "cv" | "letter" | "portfolio" | "dm" | "followUp5" | "followUp12";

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
  notes: string;
  needsReview: boolean;
  source: string;
  isDemo: boolean;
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
