"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ApiTokenUI,
  AppearanceSettings,
  CareerBrainView,
  JobUI,
  McpToolMeta,
  ProfileUI,
  ProgressUI,
  ToastTone,
  TodayMeta,
} from "@/lib/types";
import { computeProgress } from "@/lib/progress";
import { evaluateDealbreakers } from "@/lib/fit";
import { loadSampleData, updateJobStatus } from "@/app/actions";
import Sidebar from "./Sidebar";
import TodayView from "./TodayView";
import PipelineView from "./PipelineView";
import AddJobView from "./AddJobView";
import ProfileView from "./ProfileView";
import ProfileDrawer from "./ProfileDrawer";
import PlanView from "./PlanView";
import SettingsView from "./SettingsView";
import JobDrawer from "./JobDrawer";
import { Button, cn } from "./ui";

type Toast = { id: number; message: string; tone: ToastTone };

type CareerBrainAppProps = {
  initialProfile: ProfileUI;
  initialJobs: JobUI[];
  initialTokens: ApiTokenUI[];
  initialProgress: ProgressUI;
  mcpTools: McpToolMeta[];
  initialJobId?: number | null;
  initialView?: CareerBrainView;
  today: TodayMeta;
};

const APPEARANCE_KEY = "careeros:appearance:v1";
const DEFAULT_APPEARANCE: AppearanceSettings = {
  compact: false,
  showDemo: true,
  reduceMotion: false,
};

const TITLES: Record<CareerBrainView, string> = {
  today: "Today",
  pipeline: "Pipeline",
  add: "Add job",
  profile: "Profile",
  plan: "Plan",
  settings: "Settings",
};

const TOAST_STYLES: Record<ToastTone, string> = {
  indigo: "border-indigo-500/40 text-zinc-100",
  amber: "border-amber-500/40 text-amber-200",
  green: "border-emerald-500/40 text-emerald-200",
  red: "border-rose-500/40 text-rose-200",
};

const TOAST_ICONS: Record<ToastTone, string> = {
  indigo: "ph ph-info text-indigo-400",
  amber: "ph ph-warning-circle text-amber-400",
  green: "ph ph-check-circle text-emerald-400",
  red: "ph ph-x-circle text-rose-400",
};

export default function CareerBrainApp({
  initialProfile,
  initialJobs,
  initialTokens,
  initialProgress,
  mcpTools,
  initialJobId,
  initialView,
  today,
}: CareerBrainAppProps) {
  const [view, setView] = useState<CareerBrainView>(
    initialView ?? (initialJobId ? "pipeline" : "today"),
  );
  const [profile, setProfile] = useState<ProfileUI>(initialProfile);
  const [jobs, setJobs] = useState<JobUI[]>(initialJobs);
  const [tokens, setTokens] = useState<ApiTokenUI[]>(initialTokens);
  const [progress, setProgress] = useState<ProgressUI>(initialProgress);
  const [activeJobId, setActiveJobId] = useState<number | null>(initialJobId ?? null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);

  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [appearanceReady, setAppearanceReady] = useState(false);

  const showToast = useCallback((message: string, tone: ToastTone = "indigo") => {
    const id = ++toastSeq.current;
    setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 40000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(APPEARANCE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
        setAppearance({
          compact: parsed.compact === true,
          showDemo: parsed.showDemo !== false,
          reduceMotion: parsed.reduceMotion === true,
        });
      }
    } catch {
      // ignore corrupt local storage
    }
    setAppearanceReady(true);
  }, []);

  useEffect(() => {
    if (!appearanceReady) return;
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
    } catch {
      // ignore quota errors
    }
  }, [appearance, appearanceReady]);

  useEffect(() => {
    setProgress(computeProgress(jobs, profile.settings.weeklyGoal));
  }, [jobs, profile.settings.weeklyGoal]);

  const activeJob = useMemo(
    () => jobs.find((job) => job.id === activeJobId) ?? null,
    [jobs, activeJobId],
  );
  const demoCount = useMemo(() => jobs.filter((job) => job.isDemo).length, [jobs]);

  function navigate(next: CareerBrainView) {
    setView(next);
    setNavOpen(false);
  }

  function handleJobCreated(job: JobUI) {
    setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
    setActiveJobId(job.id);
    setView("pipeline");
  }

  function handleJobUpdated(job: JobUI) {
    setJobs((current) => current.map((item) => (item.id === job.id ? job : item)));
  }

  async function handleStatus(jobId: number, status: string) {
    const result = await updateJobStatus(jobId, status);
    if (!result.ok) {
      showToast(result.error, "red");
      return;
    }
    handleJobUpdated(result.data);
    showToast(`Moved to ${status}.`, status === "Applied" ? "green" : "indigo");
  }

  function handleProfileUpdated(next: ProfileUI) {
    setProfile(next);
    setJobs((current) =>
      current.map((job) => {
        const evaluated = evaluateDealbreakers(job, next.settings.dealbreakers);
        return {
          ...job,
          dealbreakers: evaluated.dealbreakers,
          unknowns: evaluated.unknowns,
          blocked: evaluated.dealbreakers.length > 0,
        };
      }),
    );
  }

  function handleSamplesLoaded(sampleJobs: JobUI[]) {
    setJobs((current) => [
      ...sampleJobs,
      ...current.filter((job) => !job.isDemo),
    ]);
  }

  function handleDemoCleared() {
    setJobs((current) => current.filter((job) => !job.isDemo));
  }

  async function handleLoadSample() {
    if (sampleBusy) return;
    setSampleBusy(true);
    try {
      const result = await loadSampleData();
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      handleSamplesLoaded(result.data);
      showToast(`Sample data ready (${result.data.length} jobs). Samples never count.`, "amber");
      setView("pipeline");
    } finally {
      setSampleBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "min-h-screen bg-canvas",
        appearance.compact && "compact-ui",
        appearance.reduceMotion && "reduce-motion",
      )}
    >
      <div className="flex">
        <Sidebar
          view={view}
          onView={navigate}
          profile={profile}
          activePipeline={progress.activePipeline}
          open={navOpen}
          onClose={() => setNavOpen(false)}
        />

        <div className="min-w-0 flex-1">
          <header className="glass-header sticky top-0 z-20 border-b border-borderSubtle">
            <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button
                type="button"
                aria-label="Open navigation"
                onClick={() => setNavOpen(true)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-zinc-300 lg:hidden"
              >
                <i className="ph ph-list text-base" />
              </button>
              <div className="min-w-0">
                <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-indigo-400/70">
                  Career Brain
                </p>
                <p className="truncate text-sm font-semibold text-white">{TITLES[view]}</p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <span className="hidden items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface px-2.5 py-1.5 font-mono text-[10px] text-zinc-500 md:inline-flex">
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  Africa/Addis_Ababa
                </span>
                <Button size="sm" icon="ph ph-plus" onClick={() => navigate("add")}>
                  Add job
                </Button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
            {view === "today" ? (
              <TodayView
                profile={profile}
                jobs={jobs}
                progress={progress}
                today={today}
                onOpenJob={setActiveJobId}
                onNavigate={navigate}
                onLoadSample={() => void handleLoadSample()}
                sampleBusy={sampleBusy}
              />
            ) : null}

            {view === "pipeline" ? (
              <PipelineView
                jobs={jobs}
                showDemo={appearance.showDemo}
                onOpenJob={setActiveJobId}
                onStatus={handleStatus}
                onAdd={() => navigate("add")}
                onLoadSample={() => void handleLoadSample()}
                sampleBusy={sampleBusy}
              />
            ) : null}

            {view === "add" ? (
              <AddJobView
                onCreated={handleJobCreated}
                onOpenSettings={() => navigate("settings")}
                showToast={showToast}
              />
            ) : null}

            {view === "profile" ? (
              <ProfileView profile={profile} onEdit={() => setProfileOpen(true)} showToast={showToast} />
            ) : null}

            {view === "plan" ? (
              <PlanView
                profile={profile}
                jobs={jobs}
                progress={progress}
                onProfileUpdated={handleProfileUpdated}
                onOpenSettings={() => navigate("settings")}
                showToast={showToast}
              />
            ) : null}

            {view === "settings" ? (
              <SettingsView
                profile={profile}
                tokens={tokens}
                demoCount={demoCount}
                mcpTools={mcpTools}
                appearance={appearance}
                onAppearanceChange={setAppearance}
                onProfileUpdated={handleProfileUpdated}
                onTokensChange={setTokens}
                onSampleLoaded={handleSamplesLoaded}
                onDemoCleared={handleDemoCleared}
                showToast={showToast}
              />
            ) : null}
          </main>
        </div>
      </div>

      {activeJob ? (
        <JobDrawer
          key={activeJob.id}
          job={activeJob}
          profile={profile}
          onClose={() => setActiveJobId(null)}
          onJobUpdated={handleJobUpdated}
          showToast={showToast}
        />
      ) : null}

      {profileOpen ? (
        <ProfileDrawer
          profile={profile}
          onClose={() => setProfileOpen(false)}
          onSaved={handleProfileUpdated}
          showToast={showToast}
        />
      ) : null}

      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              "pointer-events-auto flex items-center gap-2.5 rounded-xl border bg-elevated/95 px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md",
              TOAST_STYLES[toast.tone],
            )}
          >
            <i className={cn(TOAST_ICONS[toast.tone], "text-base")} />
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="grid h-5 w-5 flex-none place-items-center rounded-full opacity-60 transition hover:bg-white/10 hover:opacity-100"
            >
              <i className="ph ph-x text-xs" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
