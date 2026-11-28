import { addisDaysBetween, startOfAddisWeek } from "./dates";
import type { ProgressUI } from "./types";

export type ProgressJob = {
  status: string;
  appliedAt: Date | string | null;
  isDemo: boolean;
};

const CLOSED_STATUSES = new Set(["Rejected", "Ghosted"]);
const FOLLOW_UP_STATUSES = new Set(["Applied", "Follow-up"]);

/**
 * Pure progress maths so the server and the client agree.
 * Demo rows are excluded from every count, including follow-ups.
 */
export function computeProgress(
  jobs: ProgressJob[],
  weeklyGoal: number,
  now = new Date(),
): ProgressUI {
  const realJobs = jobs.filter((job) => !job.isDemo);
  const weekStart = startOfAddisWeek(now).getTime();
  const weekEnd = weekStart + 7 * 86_400_000;

  let appliedThisWeek = 0;
  let followUpsDue = 0;
  let interviews = 0;
  let activePipeline = 0;
  const byStatus: Record<string, number> = {};

  for (const job of realJobs) {
    byStatus[job.status] = (byStatus[job.status] ?? 0) + 1;
    if (job.status === "Interview") interviews += 1;
    if (!CLOSED_STATUSES.has(job.status)) activePipeline += 1;

    if (job.appliedAt) {
      const applied = new Date(job.appliedAt);
      const appliedTime = applied.getTime();
      if (appliedTime >= weekStart && appliedTime < weekEnd) appliedThisWeek += 1;
      if (
        FOLLOW_UP_STATUSES.has(job.status) &&
        addisDaysBetween(applied, now) >= 5
      ) {
        followUpsDue += 1;
      }
    }
  }

  return {
    weeklyGoal,
    appliedThisWeek,
    remaining: Math.max(0, weeklyGoal - appliedThisWeek),
    activePipeline,
    followUpsDue,
    interviews,
    byStatus,
    generatedAt: now.toISOString(),
  };
}

export type RankableJob = {
  id: number;
  status: string;
  isDemo: boolean;
  appliedAt: string | Date | null;
  deadline: string | Date | null;
  needsReview: boolean;
};

export type RankedJob<T extends RankableJob> = {
  job: T;
  reason: string;
  priority: number;
};

/**
 * "Up next" is deliberately demo-free. It ranks concrete next actions rather
 * than simply showing the newest saved job.
 */
export function rankNextJobs<T extends RankableJob>(
  jobs: T[],
  now = new Date(),
  limit = 5,
): Array<RankedJob<T>> {
  const ranked: Array<RankedJob<T>> = [];

  for (const job of jobs) {
    if (job.isDemo) continue;
    if (job.status === "Rejected" || job.status === "Ghosted") continue;

    let priority = 0;
    let reason = "Continue this application";

    if (job.status === "Offer") {
      priority = 98;
      reason = "Respond to the offer";
    } else if (job.status === "Interview") {
      priority = 92;
      reason = "Prepare for the interview";
    } else if (job.status === "Follow-up") {
      priority = 88;
      reason = "Follow up on the conversation";
    } else if (job.status === "Applied" && job.appliedAt) {
      const days = addisDaysBetween(new Date(job.appliedAt), now);
      if (days >= 5) {
        priority = 90 + Math.min(days, 10);
        reason = `Follow up — Day ${days}`;
      } else {
        priority = 38;
        reason = `Waiting — follow up on Day 5 (Day ${days} now)`;
      }
    } else if (job.needsReview) {
      priority = 80;
      reason = "Review the extracted details";
    } else if (job.status === "Tailored") {
      priority = 72;
      reason = "Apply with your saved kit";
    } else if (job.status === "Saved") {
      priority = 34;
      reason = "Tailor your application";
    }

    if (job.deadline) {
      const daysToDeadline = addisDaysBetween(now, new Date(job.deadline));
      if (daysToDeadline >= 0 && daysToDeadline <= 7) {
        // Deadline pressure can outrank a merely tailored application.
        priority += 50 - daysToDeadline * 4;
        reason =
          daysToDeadline === 0
            ? "Deadline today — submit now"
            : `Deadline in ${daysToDeadline} day${daysToDeadline === 1 ? "" : "s"}`;
      }
    }

    ranked.push({ job, reason, priority });
  }

  return ranked
    .sort((a, b) => b.priority - a.priority || b.job.id - a.job.id)
    .slice(0, limit);
}
