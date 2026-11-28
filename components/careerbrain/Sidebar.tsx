"use client";

import type { CareerBrainView, ProfileUI } from "@/lib/types";
import { cn } from "./ui";

type NavItem = {
  id: CareerBrainView;
  label: string;
  icon: string;
  badge?: number;
};

type SidebarProps = {
  view: CareerBrainView;
  onView: (view: CareerBrainView) => void;
  profile: ProfileUI;
  activePipeline: number;
  open: boolean;
  onClose: () => void;
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ME";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function SidebarBody({
  view,
  onView,
  profile,
  activePipeline,
}: Omit<SidebarProps, "open" | "onClose">) {
  const nav: NavItem[] = [
    { id: "today", label: "Today", icon: "ph ph-sun-horizon" },
    { id: "pipeline", label: "Pipeline", icon: "ph ph-kanban", badge: activePipeline },
    { id: "add", label: "Add job", icon: "ph ph-plus-circle" },
    { id: "profile", label: "Profile", icon: "ph ph-user-circle" },
    { id: "plan", label: "Plan", icon: "ph ph-target" },
    { id: "settings", label: "Settings", icon: "ph ph-gear-six" },
  ];

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-3 px-5 pb-6 pt-6">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-400/30 bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/20">
          <i className="ph-bold ph-command text-base text-white" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-white">CareerOS</p>
          <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-indigo-400/80">
            Career Brain
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 px-3" aria-label="Career Brain navigation">
        {nav.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onView(item.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "border border-indigo-500/20 bg-indigo-500/10 text-white"
                  : "border border-transparent text-zinc-400 hover:bg-elevated hover:text-zinc-100",
                item.id === "add" && !active && "mt-2 text-indigo-300",
              )}
            >
              <i className={cn(item.icon, "text-base", active ? "text-indigo-400" : "")} />
              <span>{item.label}</span>
              {typeof item.badge === "number" && item.badge > 0 ? (
                <span className="ml-auto rounded-md border border-borderSubtle bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="px-3 pb-4">
        <div className="rounded-xl border border-borderSubtle bg-elevated/60 p-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-500/25 bg-indigo-500/10 text-[10px] font-semibold text-indigo-200">
              {initials(profile.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-zinc-200">
                {profile.name || "Your name"}
              </p>
              <p className="truncate text-[10px] text-zinc-500">
                {profile.headline || "Set your headline"}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-borderSubtle pt-2.5">
            <button
              type="button"
              onClick={() => onView("settings")}
              className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
            >
              <i className="ph ph-sliders-horizontal text-xs" />
              Preferences
            </button>
            <a
              href="/classic"
              className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-600 transition-colors hover:text-zinc-300"
            >
              Classic UI
              <i className="ph ph-arrow-up-right text-xs" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Sidebar({ view, onView, profile, activePipeline, open, onClose }: SidebarProps) {
  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-borderSubtle bg-surface/60 lg:block">
        <SidebarBody
          view={view}
          onView={onView}
          profile={profile}
          activePipeline={activePipeline}
        />
      </aside>

      {open ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="overlay-fade absolute inset-0 bg-black/70"
            onClick={onClose}
          />
          <aside className="drawer-panel relative z-10 h-full w-72 border-r border-borderSubtle bg-surface">
            <SidebarBody
              view={view}
              onView={(next) => {
                onView(next);
                onClose();
              }}
              profile={profile}
              activePipeline={activePipeline}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}
