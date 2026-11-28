import type { HuntSettings } from "./settings";

export type PortfolioLink = {
  id: string;
  title: string;
  url: string;
  stack: string[];
  pitch: string;
};

export type ExperienceBlock = {
  id: string;
  role: string;
  org: string;
  period: string;
  tags: string[];
  bullets: string[];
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
};

export type KitBullet = { text: string; src?: number };
export type KitCvBlock = { blockId: string; bullets: KitBullet[] };
export type KitCv = {
  headline?: string;
  summary?: string;
  skills?: string[];
  blocks: KitCvBlock[];
};

export type KitUI = {
  id: number;
  version: number;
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
