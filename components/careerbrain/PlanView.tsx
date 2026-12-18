"use client";

import { useEffect, useMemo, useState } from "react";
import type { JobUI, ProfileUI, ProgressUI } from "@/lib/types";
import { saveHuntSettings } from "@/app/actions";
import { addisDayKey, formatAddisDate, startOfAddisWeek } from "@/lib/dates";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  StatCard,
  cn,
} from "./ui";

const PLAN_KEY = "careeros:plan:v1";

const PLAN_ITEMS = [
  { id: "tailor", label: "Tailor 2–3 applications from the master profile" },
  { id: "followup", label: "Clear every Day-5 follow-up" },
  { id: "saved", label: "Review the Saved column and archive dead roles" },
  { id: "interview", label: "Prepare two interview stories with numbers" },
  { id: "portfolio", label: "Refresh one portfolio case study" },
  { id: "log", label: "Log the week: applications, replies, next steps" },
];

type PlanViewProps = {
  profile: ProfileUI;
  jobs: JobUI[];
  progress: ProgressUI;
  onProfileUpdated: (profile: ProfileUI) => void;
  onOpenSettings: () => void;
  showToast: (message: string, tone?: "indigo" | "amber" | "green" | "red") => void;
};

export default function PlanView({
  profile,
  jobs,
  progress,
  onProfileUpdated,
  onOpenSettings,
  showToast,
}: PlanViewProps) {
  const [goal, setGoal] = useState(String(profile.settings.weeklyGoal));
  const [savingGoal, setSavingGoal] = useState(false);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [planReady, setPlanReady] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PLAN_KEY);
      if (raw) setChecks(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      // ignore corrupt local storage
    }
    setPlanReady(true);
  }, []);

  useEffect(() => {
    if (!planReady) return;
    try {
      localStorage.setItem(PLAN_KEY, JSON.stringify(checks));
    } catch {
      // ignore quota errors
    }
  }, [checks, planReady]);

  const week = useMemo(() => {
    const now = new Date();
    const start = startOfAddisWeek(now);
    const todayKey = addisDayKey(now);
    const realJobs = jobs.filter((job) => !job.isDemo && job.appliedAt);
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(start.getTime() + index * 86_400_000);
      const key = addisDayKey(day);
      const count = realJobs.filter((job) => addisDayKey(new Date(job.appliedAt as string)) === key).length;
      return {
        key,
        label: formatAddisDate(day, { weekday: "short" }),
        day: formatAddisDate(day, { day: "numeric" }),
        count,
        today: key === todayKey,
      };
    });
  }, [jobs]);

  const done = PLAN_ITEMS.filter((item) => checks[item.id]).length;
  const rules = profile.settings.dealbreakers;
  const activeRules = [
    rules.enforceLocationEligibility ? "Location eligibility enforced" : null,
    rules.minPayUsdMonth !== null ? `≥ $${rules.minPayUsdMonth.toLocaleString("en-US")}/mo` : null,
    rules.maxTzGapHours !== null ? `≤ ${rules.maxTzGapHours}h timezone gap` : null,
    rules.contractTypes.length > 0 ? rules.contractTypes.join(", ") : null,
  ].filter((value): value is string => !!value);

  async function saveGoal() {
    const value = Number(goal);
    if (!Number.isFinite(value) || value < 1) {
      showToast("Weekly goal must be at least 1.", "red");
      return;
    }
    setSavingGoal(true);
    try {
      const result = await saveHuntSettings({ weeklyGoal: value });
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      onProfileUpdated(result.data);
      setGoal(String(result.data.settings.weeklyGoal));
      showToast("Weekly goal updated.", "green");
    } finally {
      setSavingGoal(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Plan</h1>
          <p className="mt-1 text-sm text-zinc-500">
            A calm weekly operating rhythm. Goal and rules live in your profile; checkboxes stay on this
            device.
          </p>
        </div>
        <Button icon="ph ph-sliders-horizontal" onClick={onOpenSettings}>
          Hunt settings
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="card-pad p-5 lg:col-span-2">
          <CardHeader
            title="This week in Addis"
            subtitle="Monday to Sunday, Africa/Addis_Ababa. Sample rows are excluded."
            icon="ph ph-calendar-check"
            className="px-0 pt-0"
          />
          <div className="mt-5 grid grid-cols-7 gap-1.5">
            {week.map((day) => (
              <div
                key={day.key}
                className={cn(
                  "rounded-xl border px-1.5 py-2.5 text-center",
                  day.today
                    ? "border-indigo-500/40 bg-indigo-500/10"
                    : "border-borderSubtle bg-canvas/50",
                )}
              >
                <p className="text-[9px] font-medium uppercase tracking-wide text-zinc-500">{day.label}</p>
                <p className={cn("mt-0.5 font-mono text-sm", day.today ? "text-indigo-200" : "text-zinc-300")}>
                  {day.day}
                </p>
                <div className="mt-1.5 flex h-1.5 items-center justify-center gap-0.5">
                  {day.count === 0 ? (
                    <span className="h-1 w-1 rounded-full bg-zinc-700" />
                  ) : (
                    Array.from({ length: Math.min(day.count, 4) }, (_, index) => (
                      <span key={index} className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
                    ))
                  )}
                </div>
                <p className="mt-1 font-mono text-[9px] text-zinc-600">{day.count || ""}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Applied" value={progress.appliedThisWeek} sub="This week" icon="ph ph-paper-plane-tilt" />
            <StatCard label="Remaining" value={progress.remaining} sub={`Goal ${progress.weeklyGoal}`} icon="ph ph-target" tone="sky" />
            <StatCard label="Follow-ups" value={progress.followUpsDue} sub="Due now" icon="ph ph-clock-counter-clockwise" tone="amber" />
            <StatCard label="Active" value={progress.activePipeline} sub="Open pipeline" icon="ph ph-funnel" tone="green" />
          </div>

          <div className="mt-5 flex flex-wrap items-end gap-2 border-t border-borderSubtle pt-4">
            <Field label="Weekly application goal" className="w-40">
              <Input
                type="number"
                min={1}
                max={100}
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
              />
            </Field>
            <Button variant="primary" icon="ph ph-check" onClick={() => void saveGoal()} disabled={savingGoal}>
              {savingGoal ? "Saving…" : "Save goal"}
            </Button>
            <p className="pb-2 text-[11px] text-zinc-600">One goal, counted on the Addis calendar.</p>
          </div>
        </Card>

        <Card className="card-pad p-5">
          <CardHeader
            title="Weekly checklist"
            subtitle="Saved in localStorage on this device."
            icon="ph ph-checks"
            action={<Badge tone={done === PLAN_ITEMS.length ? "green" : "indigo"}>{done}/{PLAN_ITEMS.length}</Badge>}
            className="px-0 pt-0"
          />
          <div className="mt-4 space-y-1.5">
            {PLAN_ITEMS.map((item) => {
              const checked = !!checks[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setChecks((current) => ({ ...current, [item.id]: !checked }))}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-elevated/60"
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors",
                      checked
                        ? "border-indigo-400/50 bg-indigo-500 text-white"
                        : "border-zinc-700 bg-canvas",
                    )}
                  >
                    {checked ? <i className="ph-bold ph-check text-[9px]" /> : null}
                  </span>
                  <span
                    className={cn(
                      "text-xs leading-relaxed",
                      checked ? "text-zinc-600 line-through" : "text-zinc-300",
                    )}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 border-t border-borderSubtle pt-3">
            <p className="text-[10px] leading-relaxed text-zinc-600">
              This list is intentionally local. The weekly goal and dealbreakers are stored in the database so
              MCP can read them.
            </p>
          </div>
        </Card>
      </div>

      <Card className="card-pad p-5">
        <CardHeader
          title="Active hunt rules"
          subtitle="Unknown job facts are reported as unknowns, never as failures."
          icon="ph ph-shield-check"
          action={
            <Button size="sm" variant="ghost" onClick={onOpenSettings}>
              Edit rules
            </Button>
          }
          className="px-0 pt-0"
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {activeRules.length > 0 ? (
            activeRules.map((rule) => (
              <span
                key={rule}
                className="rounded-lg border border-indigo-500/20 bg-indigo-500/[0.07] px-2.5 py-1.5 text-xs text-indigo-200"
              >
                {rule}
              </span>
            ))
          ) : (
            <p className="text-xs leading-relaxed text-zinc-500">
              No dealbreakers active. Every job stays visible; fit is still scored against your skills.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
