"use client";

import { useState } from "react";
import { trackSkillGrowth } from "@/app/actions";
import type {
  GrowthStatus,
  JobUI,
  KitAnalysis,
  ProfileUI,
  SkillMatch,
  ToastTone,
} from "@/lib/types";
import DiffText from "./DiffText";
import { cn } from "./utils";

type KitChangesProps = {
  job: JobUI;
  analysis: KitAnalysis | null;
  profile: ProfileUI;
  showToast: (message: string, tone?: ToastTone) => void;
  onProfileUpdated: (profile: ProfileUI) => void;
  onOpenBrain: () => void;
};

const KIND_LABEL: Record<SkillMatch["kind"], string> = {
  matched: "Exact",
  adjacent: "Adjacent",
  gap: "Gap",
};

const KIND_STYLE: Record<SkillMatch["kind"], string> = {
  matched: "bg-emerald-500/10 text-emerald-300 border-emerald-500/25",
  adjacent: "bg-indigo-500/10 text-indigo-300 border-indigo-500/25",
  gap: "bg-amber-500/10 text-amber-300 border-amber-500/25",
};

const GROWTH_LABEL: Record<GrowthStatus, string> = {
  learning: "Learning",
  "ready-to-add": "Ready to add",
  learned: "Learned",
};

const GROWTH_STYLE: Record<GrowthStatus, string> = {
  learning: "text-sky-300 bg-sky-500/10 border-sky-500/25",
  "ready-to-add": "text-indigo-300 bg-indigo-500/10 border-indigo-500/25",
  learned: "text-emerald-300 bg-emerald-500/10 border-emerald-500/25",
};

function normalize(value: string) {
  return value.trim().toLowerCase();
}

export default function KitChanges({
  job,
  analysis,
  profile,
  showToast,
  onProfileUpdated,
  onOpenBrain,
}: KitChangesProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const changes = analysis?.changes ?? [];
  const matches = analysis?.skillMatches?.length ? analysis.skillMatches : job.skillMatches;
  const growth = profile.skillProfile.growth;

  const matched = matches.filter((match) => match.kind === "matched");
  const adjacent = matches.filter((match) => match.kind === "adjacent");
  const gaps = matches.filter((match) => match.kind === "gap");
  const quickWins = matches.filter((match) => match.learnable && match.kind !== "matched");

  const growthFor = (skill: string) =>
    growth.find((entry) => normalize(entry.skill) === normalize(skill));

  async function track(skill: string, status: GrowthStatus) {
    setBusy(`${skill}:${status}`);
    const res = await trackSkillGrowth({ skill, status });
    setBusy(null);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    showToast(
      status === "learned"
        ? `${skill} is now a verified skill — future kits can use it.`
        : `${skill} moved to ${GROWTH_LABEL[status].toLowerCase()} in your growth log.`,
      status === "learned" ? "green" : "indigo",
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 space-y-3">
        <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <i className="ph-bold ph-git-diff text-indigo-400" />
                What changed versus your Master Profile
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Struck text comes from the master profile. Highlighted text is the tailored
                wording. Nothing new is invented.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
              {changes.length} change{changes.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        {changes.length ? (
          changes.map((change) => (
            <div
              key={change.id}
              className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs sm:text-sm font-semibold text-zinc-100">{change.label}</h4>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono uppercase bg-elevated text-zinc-400 border border-borderSubtle">
                  {change.kind}
                </span>
              </div>
              <DiffText before={change.before} after={change.after} />
              {change.reasons.length > 0 && (
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                  {change.reasons.map((reason, index) => (
                    <li key={index} className="flex items-start gap-1.5">
                      <i className="ph ph-arrow-elbow-down-right text-indigo-400 mt-0.5" />
                      {reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))
        ) : (
          <div className="bg-surface border border-borderSubtle rounded-2xl p-6 space-y-2">
            <p className="text-sm text-zinc-200 font-medium">No textual changes in this version.</p>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {analysis
                ? "This version reorders verified facts without rewording them. Tailor with AI enabled to rephrase bullets and the summary, or edit the CV in the Tailored CV tab."
                : "Generate a kit first to see how it differs from your Master Profile."}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <i className="ph-bold ph-target text-emerald-400" /> Skill match
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Exact facts, transferable adjacency, and honest gaps for this JD.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center">
            {[
              { label: "Exact", value: matched.length, tone: "text-emerald-300" },
              { label: "Adjacent", value: adjacent.length, tone: "text-indigo-300" },
              { label: "Gaps", value: gaps.length, tone: "text-amber-300" },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl bg-canvas border border-borderSubtle px-2 py-2"
              >
                <div className={cn("font-mono text-lg font-semibold", item.tone)}>{item.value}</div>
                <div className="text-[10px] uppercase tracking-wide text-zinc-500">{item.label}</div>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            {matches.length ? (
              matches.map((match) => (
                <div
                  key={match.skill}
                  className="rounded-xl bg-canvas border border-borderSubtle p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-100">{match.skill}</span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-mono border",
                        KIND_STYLE[match.kind],
                      )}
                    >
                      {KIND_LABEL[match.kind]}
                    </span>
                  </div>
                  {match.related.length > 0 && (
                    <p className="text-[10px] text-zinc-500">
                      via {match.related.join(", ")}
                    </p>
                  )}
                  <p className="text-[10px] leading-relaxed text-zinc-400">{match.reason}</p>
                </div>
              ))
            ) : (
              <p className="text-xs text-zinc-500">
                No skill overlap found yet. Add skills in Master Brain so this JD can be classified.
              </p>
            )}
          </div>
        </div>

        <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <i className="ph-bold ph-seedling text-lime-400" /> Growth
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Quick wins worth learning, tracked in your living profile.
              </p>
            </div>
          </div>

          {quickWins.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-lime-400/80">
                Learnable next
              </div>
              {quickWins.map((match) => {
                const entry = growthFor(match.skill);
                return (
                  <div
                    key={match.skill}
                    className="rounded-xl bg-canvas border border-lime-500/20 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-100">{match.skill}</span>
                      <span className="text-[10px] font-mono text-lime-300">
                        {match.effort === "quick" ? "days" : match.effort}
                      </span>
                    </div>
                    {entry ? (
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded text-[10px] border",
                            GROWTH_STYLE[entry.status],
                          )}
                        >
                          {GROWTH_LABEL[entry.status]}
                        </span>
                        {entry.status !== "learned" && (
                          <button
                            type="button"
                            onClick={() => void track(match.skill, "learned")}
                            disabled={busy === `${match.skill}:learned`}
                            className="text-[10px] text-emerald-300 hover:text-emerald-200 disabled:opacity-50"
                          >
                            Mark learned
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void track(match.skill, "learning")}
                        disabled={busy === `${match.skill}:learning`}
                        className="w-full py-1 rounded-lg bg-lime-500/10 hover:bg-lime-500/20 border border-lime-500/25 text-[10px] text-lime-200 disabled:opacity-50"
                      >
                        {busy === `${match.skill}:learning` ? "Adding…" : "Start learning"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {gaps.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400/80">
                Real gaps
              </div>
              {gaps.map((match) => {
                const entry = growthFor(match.skill);
                return (
                  <div
                    key={match.skill}
                    className="flex items-center justify-between gap-2 rounded-lg bg-canvas border border-borderSubtle px-2.5 py-1.5"
                  >
                    <span className="text-[11px] text-zinc-300">{match.skill}</span>
                    {entry ? (
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[10px] border",
                          GROWTH_STYLE[entry.status],
                        )}
                      >
                        {GROWTH_LABEL[entry.status]}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void track(match.skill, "learning")}
                        disabled={busy === `${match.skill}:learning`}
                        className="text-[10px] text-indigo-300 hover:text-indigo-200 disabled:opacity-50"
                      >
                        Track
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {growth.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-borderSubtle">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                Growth log
              </div>
              {growth.map((entry) => (
                <div
                  key={`${entry.skill}-${entry.since}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-canvas border border-borderSubtle px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-zinc-200 truncate">{entry.skill}</div>
                    <div className="text-[9px] font-mono text-zinc-500">since {entry.since}</div>
                  </div>
                  <select
                    value={entry.status}
                    onChange={(event) =>
                      void track(entry.skill, event.target.value as GrowthStatus)
                    }
                    disabled={busy?.startsWith(`${entry.skill}:`)}
                    className={cn(
                      "bg-transparent border rounded-md px-1.5 py-0.5 text-[10px] outline-none cursor-pointer",
                      GROWTH_STYLE[entry.status],
                    )}
                  >
                    {(["learning", "ready-to-add", "learned"] as GrowthStatus[]).map((status) => (
                      <option key={status} value={status} className="bg-zinc-900 text-zinc-200">
                        {GROWTH_LABEL[status]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {!quickWins.length && !gaps.length && !growth.length && (
            <p className="text-xs text-zinc-500 leading-relaxed">
              No gaps or quick wins for this JD. Tune the profile or tailor another role to see
              learning suggestions.
            </p>
          )}

          <button
            type="button"
            onClick={onOpenBrain}
            className="w-full py-1.5 rounded-xl bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 flex items-center justify-center gap-1.5"
          >
            <i className="ph ph-pencil-simple" />
            Edit skills, adjacency & growth log
          </button>
        </div>
      </div>
    </div>
  );
}
