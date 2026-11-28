"use client";

import { useMemo, useState } from "react";
import type { JobUI } from "@/lib/types";
import { JOB_STATUSES } from "@/lib/statuses";
import { formatAddisDate } from "@/lib/dates";
import { rankNextJobs } from "@/lib/progress";
import {
  Badge,
  Button,
  Card,
  CompanyAvatar,
  EmptyState,
  Input,
  Select,
  StatusPill,
  cn,
} from "./ui";

type Filter = "all" | (typeof JOB_STATUSES)[number] | "closed";
type Sort = "priority" | "newest" | "fit";

type PipelineViewProps = {
  jobs: JobUI[];
  showDemo: boolean;
  onOpenJob: (id: number) => void;
  onStatus: (id: number, status: string) => Promise<void>;
  onAdd: () => void;
  onLoadSample: () => void;
  sampleBusy: boolean;
};

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "Saved", label: "Saved" },
  { id: "Tailored", label: "Tailored" },
  { id: "Applied", label: "Applied" },
  { id: "Follow-up", label: "Follow-up" },
  { id: "Interview", label: "Interview" },
  { id: "Offer", label: "Offer" },
  { id: "closed", label: "Closed" },
];

function deadlineLabel(deadline: string | null): string | null {
  if (!deadline) return null;
  const date = new Date(deadline);
  if (Number.isNaN(date.getTime())) return null;
  return formatAddisDate(date, { month: "short", day: "numeric" });
}

export default function PipelineView({
  jobs,
  showDemo,
  onOpenJob,
  onStatus,
  onAdd,
  onLoadSample,
  sampleBusy,
}: PipelineViewProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("priority");
  const [query, setQuery] = useState("");
  const [pendingId, setPendingId] = useState<number | null>(null);

  const realJobs = useMemo(() => jobs.filter((job) => !job.isDemo), [jobs]);
  const demoJobs = useMemo(() => jobs.filter((job) => job.isDemo), [jobs]);
  const visible = showDemo ? jobs : realJobs;

  const counts = useMemo(() => {
    const base: Record<string, number> = {};
    for (const job of realJobs) base[job.status] = (base[job.status] ?? 0) + 1;
    base.all = realJobs.length;
    base.closed = (base.Rejected ?? 0) + (base.Ghosted ?? 0);
    return base;
  }, [realJobs]);

  const rank = useMemo(() => {
    const ranked = rankNextJobs(realJobs, new Date(), realJobs.length || 1);
    return new Map(ranked.map((entry, index) => [entry.job.id, index]));
  }, [realJobs]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = visible.filter((job) => {
      if (filter === "closed" && !["Rejected", "Ghosted"].includes(job.status)) return false;
      if (filter !== "all" && filter !== "closed" && job.status !== filter) return false;
      if (!needle) return true;
      return `${job.role} ${job.company} ${job.source}`.toLowerCase().includes(needle);
    });

    return [...list].sort((a, b) => {
      if (sort === "newest") {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sort === "fit") {
        return (b.fitScore ?? -1) - (a.fitScore ?? -1);
      }
      const aRank = rank.get(a.id);
      const bRank = rank.get(b.id);
      if (aRank !== undefined || bRank !== undefined) {
        return (aRank ?? 999) - (bRank ?? 999);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [visible, filter, query, sort, rank]);

  async function changeStatus(job: JobUI, status: string) {
    if (job.isDemo || pendingId !== null) return;
    setPendingId(job.id);
    try {
      await onStatus(job.id, status);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Pipeline</h1>
          <p className="mt-1 text-sm text-zinc-500">
            {counts.all} real job{counts.all === 1 ? "" : "s"} · {counts.Applied ?? 0} applied ·{" "}
            {counts.Interview ?? 0} interviewing
            {demoJobs.length > 0 ? ` · ${demoJobs.length} sample${demoJobs.length === 1 ? "" : "s"} hidden from counts` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            aria-label="Sort pipeline"
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
            className="w-auto"
          >
            <option value="priority">Sort: Up next</option>
            <option value="newest">Sort: Newest</option>
            <option value="fit">Sort: Fit</option>
          </Select>
          <Button variant="primary" icon="ph ph-plus" onClick={onAdd}>
            Add job
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-borderSubtle px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {FILTERS.map((item) => {
              const active = filter === item.id;
              const count = counts[item.id] ?? 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-elevated text-white shadow-sm"
                      : "text-zinc-500 hover:bg-elevated/60 hover:text-zinc-200",
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      "rounded px-1 font-mono text-[10px]",
                      active ? "bg-indigo-500/15 text-indigo-300" : "bg-zinc-800/70 text-zinc-500",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="ml-auto w-full sm:w-56">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search role, company, source…"
              className="py-1.5 text-xs"
            />
          </div>
        </div>

        {demoJobs.length > 0 && showDemo ? (
          <div className="flex items-center gap-2 border-b border-amber-500/15 bg-amber-500/[0.05] px-4 py-2 text-[11px] text-amber-200/80">
            <i className="ph ph-flask text-sm text-amber-400" />
            Sample rows are visible but excluded from every count, follow-up, Up next, and MCP response.
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={realJobs.length === 0 ? "ph ph-briefcase" : "ph ph-funnel"}
              title={realJobs.length === 0 ? "Your pipeline is empty" : "No jobs match this view"}
              body={
                realJobs.length === 0
                  ? "Add a job or load sample data to see the pipeline in motion."
                  : "Try a different stage, clear the search, or add a new role."
              }
            >
              <Button variant="primary" icon="ph ph-plus" onClick={onAdd}>
                Add job
              </Button>
              {realJobs.length === 0 ? (
                <Button icon="ph ph-flask" onClick={onLoadSample} disabled={sampleBusy}>
                  {sampleBusy ? "Loading…" : "Load sample data"}
                </Button>
              ) : null}
            </EmptyState>
          </div>
        ) : (
          <div className="divide-y divide-borderSubtle">
            {filtered.map((job) => {
              const due = deadlineLabel(job.deadline);
              return (
                <div
                  key={job.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenJob(job.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpenJob(job.id);
                    }
                  }}
                  className={cn(
                    "group flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-elevated/50",
                    job.isDemo && "bg-amber-500/[0.02]",
                  )}
                >
                  <CompanyAvatar company={job.company} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-medium text-zinc-100">{job.role}</p>
                      {job.isDemo ? <Badge tone="amber">Sample</Badge> : null}
                      {job.needsReview ? <Badge tone="amber">Review</Badge> : null}
                      {job.blocked ? <Badge tone="red">Dealbreaker</Badge> : null}
                    </div>
                    <p className="truncate text-xs text-zinc-500">
                      {job.company}
                      {job.source ? ` · ${job.source}` : ""}
                      {job.workMode ? ` · ${job.workMode}` : ""}
                    </p>
                  </div>

                  <div className="hidden w-24 shrink-0 text-right md:block">
                    {job.fitScore !== null ? (
                      <>
                        <p className="font-mono text-sm font-semibold text-zinc-200">
                          {job.fitScore.toFixed(1)}
                        </p>
                        <p className="text-[10px] uppercase tracking-wide text-zinc-600">fit</p>
                      </>
                    ) : (
                      <p className="text-[10px] text-zinc-600">No fit yet</p>
                    )}
                  </div>

                  <div className="hidden w-28 shrink-0 flex-col items-end gap-1 sm:flex">
                    <StatusPill status={job.status} />
                    <span className="font-mono text-[10px] text-zinc-500">
                      {job.followUpDue
                        ? `Follow up · Day ${job.daysSinceApplied}`
                        : due
                          ? `Due ${due}`
                          : job.appliedAt
                            ? `Day ${job.daysSinceApplied}`
                            : "Not applied"}
                    </span>
                  </div>

                  <div className="w-32 shrink-0" onClick={(event) => event.stopPropagation()}>
                    <Select
                      aria-label={`Status for ${job.role}`}
                      value={job.status}
                      disabled={job.isDemo || pendingId === job.id}
                      onChange={(event) => void changeStatus(job, event.target.value)}
                      className="py-1.5 text-xs"
                    >
                      {JOB_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <i className="ph ph-caret-right shrink-0 text-xs text-zinc-600 transition-colors group-hover:text-zinc-300" />
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
