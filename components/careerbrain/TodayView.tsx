"use client";

import type { JobUI, ProfileUI, ProgressUI } from "@/lib/types";
import { formatAddisDate } from "@/lib/dates";
import { rankNextJobs } from "@/lib/progress";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CompanyAvatar,
  EmptyState,
  ProgressRing,
  StatCard,
  StatusPill,
  cn,
} from "./ui";

type TodayMeta = {
  weekday: string;
  date: string;
  ethiopian: string;
  hour: number;
};

type TodayViewProps = {
  profile: ProfileUI;
  jobs: JobUI[];
  progress: ProgressUI;
  today: TodayMeta;
  onOpenJob: (id: number) => void;
  onNavigate: (view: "add" | "pipeline" | "settings") => void;
  onLoadSample: () => void;
  sampleBusy: boolean;
};

function greeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function deadlineLabel(deadline: string | null): string | null {
  if (!deadline) return null;
  const date = new Date(deadline);
  if (Number.isNaN(date.getTime())) return null;
  return formatAddisDate(date, { month: "short", day: "numeric" });
}

export default function TodayView({
  profile,
  jobs,
  progress,
  today,
  onOpenJob,
  onNavigate,
  onLoadSample,
  sampleBusy,
}: TodayViewProps) {
  const realJobs = jobs.filter((job) => !job.isDemo);
  const ranked = rankNextJobs(realJobs, new Date(), 5);
  const next = ranked[0] ?? null;
  const followUps = realJobs
    .filter((job) => job.followUpDue)
    .sort((a, b) => b.daysSinceApplied - a.daysSinceApplied);
  const needsReview = realJobs.filter((job) => job.needsReview).length;
  const hasSamples = jobs.some((job) => job.isDemo);
  const firstName = profile.name.trim().split(/\s+/)[0] || "there";
  const remaining = progress.remaining;

  if (realJobs.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-indigo-400/80">
            {today.weekday} · {today.date} · {today.ethiopian}
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            {greeting(today.hour)}, {firstName}.
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Your career brain is empty. Add a real job, or load sample data to tour the workflow.
          </p>
        </div>

        <EmptyState
          icon="ph ph-compass"
          title="Start with one real job"
          body="Paste a job description or clip a page from your browser. CareerOS extracts the role, company, pay and location signals, then shows you the next move."
        >
          <Button variant="primary" icon="ph ph-plus" onClick={() => onNavigate("add")}>
            Add your first job
          </Button>
          <Button
            icon="ph ph-flask"
            onClick={onLoadSample}
            disabled={sampleBusy}
          >
            {sampleBusy ? "Loading samples…" : "Load sample data"}
          </Button>
        </EmptyState>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-borderSubtle bg-surface p-4">
            <i className="ph ph-target text-lg text-indigo-400" />
            <p className="mt-2 text-sm font-medium text-zinc-200">Set a weekly goal</p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Choose how many applications make a good week. The ring tracks Addis weeks.
            </p>
          </div>
          <div className="rounded-xl border border-borderSubtle bg-surface p-4">
            <i className="ph ph-clock-counter-clockwise text-lg text-amber-400" />
            <p className="mt-2 text-sm font-medium text-zinc-200">Never miss Day 5</p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Follow-ups are counted in Africa/Addis_Ababa, so midnight UTC cannot skew them.
            </p>
          </div>
          <div className="rounded-xl border border-borderSubtle bg-surface p-4">
            <i className="ph ph-shield-check text-lg text-emerald-400" />
            <p className="mt-2 text-sm font-medium text-zinc-200">Three-state dealbreakers</p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Unknown pay or location never blocks a job. Only explicit facts can.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-indigo-400/80">
            {today.weekday} · {today.date} · {today.ethiopian}
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            {greeting(today.hour)}, {firstName}.
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            {next ? "One move matters most today. Start there." : "You are clear. Keep the pipeline warm."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button icon="ph ph-plus" onClick={() => onNavigate("add")}>
            Add job
          </Button>
          <Button variant="primary" icon="ph ph-kanban" onClick={() => onNavigate("pipeline")}>
            Open pipeline
          </Button>
        </div>
      </div>

      {hasSamples ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs text-amber-200/90">
          <i className="ph ph-flask text-sm text-amber-400" />
          <span>
            Sample data is loaded for the tour. Samples never count toward your goal, follow-ups, pipeline
            totals, Up next, or MCP.
          </span>
          <button
            type="button"
            onClick={() => onNavigate("settings")}
            className="ml-auto font-medium text-amber-300 underline-offset-2 hover:underline"
          >
            Manage samples
          </button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="card-pad p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-zinc-100">Weekly application goal</p>
              <p className="mt-1 text-xs text-zinc-500">
                {progress.appliedThisWeek === 0
                  ? "No applications logged this week yet."
                  : remaining === 0
                    ? "Goal met. Anything else this week is upside."
                    : `${remaining} more to hit your goal.`}
              </p>
            </div>
            <Badge tone={remaining === 0 ? "green" : "indigo"}>
              {remaining === 0 ? "Goal met" : `${remaining} to go`}
            </Badge>
          </div>
          <div className="mt-5">
            <ProgressRing
              value={progress.appliedThisWeek}
              max={progress.weeklyGoal}
              label={`${progress.appliedThisWeek} application${progress.appliedThisWeek === 1 ? "" : "s"} this week`}
              caption={`Addis week · Monday to Sunday. Goal: ${progress.weeklyGoal}.`}
            />
          </div>
          <div className="mt-5 flex flex-wrap gap-2 border-t border-borderSubtle pt-4">
            <Button size="sm" variant="primary" icon="ph ph-paper-plane-tilt" onClick={() => onNavigate("add")}>
              Log an application
            </Button>
            <Button size="sm" icon="ph ph-target" onClick={() => onNavigate("pipeline")}>
              Review pipeline
            </Button>
          </div>
        </Card>

        <Card className="card-pad relative overflow-hidden border-indigo-500/20 p-5">
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-indigo-500/10 blur-2xl" />
          <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-indigo-300/80">
            <i className="ph ph-lightning text-sm" />
            Next move
          </p>
          {next ? (
            <>
              <div className="mt-4 flex items-start gap-3">
                <CompanyAvatar company={next.job.company} size="lg" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{next.job.role}</p>
                  <p className="truncate text-xs text-zinc-400">{next.job.company}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <StatusPill status={next.job.status} />
                    {next.job.fitScore !== null ? (
                      <Badge tone="indigo">Fit {next.job.fitScore.toFixed(1)}</Badge>
                    ) : null}
                  </div>
                </div>
              </div>
              <p className="mt-4 rounded-lg border border-indigo-500/20 bg-indigo-500/10 px-3 py-2 text-xs font-medium text-indigo-200">
                {next.reason}
              </p>
              <Button
                className="mt-4 w-full"
                variant="primary"
                icon="ph ph-arrow-right"
                onClick={() => onOpenJob(next.job.id)}
              >
                Open this job
              </Button>
            </>
          ) : (
            <>
              <p className="mt-4 text-sm font-medium text-zinc-200">You are clear for now.</p>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Add a new role or check back when a follow-up comes due.
              </p>
              <Button className="mt-4 w-full" icon="ph ph-plus" onClick={() => onNavigate("add")}>
                Add a job
              </Button>
            </>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Follow-ups due"
          value={progress.followUpsDue}
          sub="Day 5 or later, Addis time"
          icon="ph ph-clock-counter-clockwise"
          tone="amber"
        />
        <StatCard
          label="Active pipeline"
          value={progress.activePipeline}
          sub="Excludes rejected & ghosted"
          icon="ph ph-funnel"
        />
        <StatCard
          label="Interviews"
          value={progress.interviews}
          sub="Live conversations"
          icon="ph ph-chats-circle"
          tone="green"
        />
        <StatCard
          label="Needs review"
          value={needsReview}
          sub="Check extracted details"
          icon="ph ph-magnifying-glass"
          tone="sky"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="card-pad lg:col-span-2">
          <CardHeader
            title="Up next"
            subtitle="Ranked by follow-ups, interviews, deadlines, and review needs. Samples are excluded."
            icon="ph ph-list-checks"
            action={
              <Button size="sm" variant="ghost" onClick={() => onNavigate("pipeline")}>
                View all
              </Button>
            }
            className="px-0 pt-0"
          />
          <div className="mt-4 space-y-2">
            {ranked.map(({ job, reason }) => (
              <button
                key={job.id}
                type="button"
                onClick={() => onOpenJob(job.id)}
                className="group flex w-full items-center gap-3 rounded-xl border border-borderSubtle bg-canvas/50 px-3 py-2.5 text-left transition-colors hover:border-borderHover hover:bg-elevated"
              >
                <CompanyAvatar company={job.company} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium text-zinc-100">{job.role}</p>
                    {job.needsReview ? <Badge tone="amber">Review</Badge> : null}
                  </div>
                  <p className="truncate text-xs text-zinc-500">{job.company}</p>
                  <p className="mt-0.5 truncate text-[11px] text-indigo-300/80">{reason}</p>
                </div>
                <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                  <StatusPill status={job.status} />
                  {job.deadline ? (
                    <span className="font-mono text-[10px] text-zinc-500">
                      Due {deadlineLabel(job.deadline)}
                    </span>
                  ) : null}
                </div>
                <i className="ph ph-caret-right shrink-0 text-xs text-zinc-600 transition-colors group-hover:text-zinc-300" />
              </button>
            ))}
          </div>
        </Card>

        <Card className="card-pad">
          <CardHeader
            title="Follow-ups due"
            subtitle="Applied or in follow-up for 5+ Addis days."
            icon="ph ph-clock-counter-clockwise"
            className="px-0 pt-0"
          />
          <div className="mt-4 space-y-2">
            {followUps.length === 0 ? (
              <p className="rounded-xl border border-dashed border-borderSubtle bg-canvas/40 px-3 py-6 text-center text-xs leading-relaxed text-zinc-500">
                No follow-ups due. Day 5 is counted on the Addis calendar.
              </p>
            ) : (
              followUps.map((job) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => onOpenJob(job.id)}
                  className="flex w-full items-center gap-2.5 rounded-lg border border-amber-500/15 bg-amber-500/[0.05] px-3 py-2 text-left transition-colors hover:border-amber-500/30"
                >
                  <CompanyAvatar company={job.company} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-zinc-200">{job.role}</p>
                    <p className="truncate text-[10px] text-zinc-500">{job.company}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-amber-300">
                    Day {job.daysSinceApplied}
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="mt-4 rounded-lg border border-borderSubtle bg-canvas/40 px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[10px] font-medium text-zinc-400">
              <i className="ph ph-map-pin text-xs text-indigo-400" />
              Africa/Addis_Ababa · UTC+3
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-600">
              A follow-up is due on the fifth Addis calendar day, even when UTC still says day four.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
