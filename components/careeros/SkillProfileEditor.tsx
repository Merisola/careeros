"use client";

import { useState } from "react";
import { saveSkillProfile } from "@/app/actions";
import { buildSkillEntries } from "@/lib/skills";
import type {
  AdjacentSkill,
  GrowthEntry,
  GrowthStatus,
  ProfileUI,
  SkillEntry,
  SkillLevel,
  SkillProfile,
  ToastTone,
} from "@/lib/types";
import { cn } from "./utils";

type SkillProfileEditorProps = {
  profile: ProfileUI;
  showToast: (message: string, tone?: ToastTone) => void;
  onProfileUpdated: (profile: ProfileUI) => void;
};

const LEVELS: SkillLevel[] = ["novice", "intermediate", "advanced", "expert"];
const GROWTH_STATUSES: GrowthStatus[] = ["learning", "ready-to-add", "learned"];

type SkillDraft = { skill: string; level: SkillLevel; evidenceText: string };
type AdjacentDraft = { skill: string; relatedText: string; note: string };
type GrowthDraft = { skill: string; status: GrowthStatus; note: string };

function seedSkills(profile: ProfileUI): SkillDraft[] {
  return buildSkillEntries(profile.skillProfile, profile.experienceBlocks, profile.skills).map(
    (entry) => ({ skill: entry.skill, level: entry.level, evidenceText: entry.evidence.join(", ") }),
  );
}

function seedAdjacent(profile: ProfileUI): AdjacentDraft[] {
  return profile.skillProfile.adjacent.map((entry) => ({
    skill: entry.skill,
    relatedText: entry.related.join(", "),
    note: entry.note ?? "",
  }));
}

function seedGrowth(profile: ProfileUI): GrowthDraft[] {
  return profile.skillProfile.growth.map((entry) => ({
    skill: entry.skill,
    status: entry.status,
    note: entry.note ?? "",
  }));
}

export default function SkillProfileEditor({
  profile,
  showToast,
  onProfileUpdated,
}: SkillProfileEditorProps) {
  const [skills, setSkills] = useState<SkillDraft[]>(() => seedSkills(profile));
  const [adjacent, setAdjacent] = useState<AdjacentDraft[]>(() => seedAdjacent(profile));
  const [growth, setGrowth] = useState<GrowthDraft[]>(() => seedGrowth(profile));
  const [saving, setSaving] = useState(false);

  function updateSkill(index: number, patch: Partial<SkillDraft>) {
    setSkills((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }
  function updateAdjacent(index: number, patch: Partial<AdjacentDraft>) {
    setAdjacent((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }
  function updateGrowth(index: number, patch: Partial<GrowthDraft>) {
    setGrowth((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addSkill() {
    setSkills((prev) => [...prev, { skill: "", level: "intermediate", evidenceText: "" }]);
  }
  function addAdjacent() {
    setAdjacent((prev) => [...prev, { skill: "", relatedText: "", note: "" }]);
  }
  function addGrowth() {
    setGrowth((prev) => [...prev, { skill: "", status: "learning", note: "" }]);
  }

  async function save() {
    const cleanedSkills: SkillEntry[] = skills
      .filter((item) => item.skill.trim())
      .map((item) => ({
        skill: item.skill.trim(),
        level: item.level,
        evidence: item.evidenceText
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
      }));
    const cleanedAdjacent: AdjacentSkill[] = adjacent
      .filter((item) => item.skill.trim())
      .map((item) => ({
        skill: item.skill.trim(),
        related: item.relatedText
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
        ...(item.note.trim() ? { note: item.note.trim() } : {}),
      }));
    const cleanedGrowth: GrowthEntry[] = growth
      .filter((item) => item.skill.trim())
      .map((item) => ({
        skill: item.skill.trim(),
        status: item.status,
        since: new Date().toISOString().slice(0, 10),
        ...(item.note.trim() ? { note: item.note.trim() } : {}),
      }));

    const payload: SkillProfile = {
      skills: cleanedSkills,
      adjacent: cleanedAdjacent,
      growth: cleanedGrowth,
    };

    setSaving(true);
    const res = await saveSkillProfile(payload);
    setSaving(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    showToast("Skills & growth saved to the living profile.");
  }

  return (
    <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-lime-400 flex items-center gap-1.5">
            <i className="ph-bold ph-seedling" /> Skills &amp; Growth
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5 max-w-2xl">
            Depth (level + evidence), adjacent skills you can honestly transfer, and the everyday
            growth log. These power the fit classification and the Changes tab in Kit Studio.
          </p>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-1.5"
        >
          <i className={saving ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
          {saving ? "Saving…" : "Save Skills & Growth"}
        </button>
      </div>

      {/* Skill levels + evidence */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            Skills &amp; levels
          </span>
          <button
            type="button"
            onClick={addSkill}
            className="text-[11px] text-indigo-300 hover:text-indigo-200 flex items-center gap-1"
          >
            <i className="ph ph-plus" /> Add skill
          </button>
        </div>
        <div className="space-y-1.5">
          {skills.map((item, index) => (
            <div
              key={index}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 rounded-xl bg-canvas border border-borderSubtle p-2"
            >
              <input
                value={item.skill}
                onChange={(event) => updateSkill(index, { skill: event.target.value })}
                placeholder="Skill (e.g., PostgreSQL)"
                className="md:col-span-4 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <select
                value={item.level}
                onChange={(event) => updateSkill(index, { level: event.target.value as SkillLevel })}
                className="md:col-span-2 bg-surface border border-borderSubtle rounded-lg px-2 py-1.5 text-xs text-zinc-200 outline-none focus:border-indigo-500"
              >
                {LEVELS.map((level) => (
                  <option key={level} value={level} className="bg-zinc-900">
                    {level}
                  </option>
                ))}
              </select>
              <input
                value={item.evidenceText}
                onChange={(event) => updateSkill(index, { evidenceText: event.target.value })}
                placeholder="Evidence (block ids / proof, comma-separated)"
                className="md:col-span-5 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => setSkills((prev) => prev.filter((_, i) => i !== index))}
                className="md:col-span-1 text-zinc-500 hover:text-rose-400 transition-colors flex items-center justify-center"
                aria-label="Remove skill"
              >
                <i className="ph ph-trash" />
              </button>
            </div>
          ))}
          {!skills.length && (
            <p className="text-xs text-zinc-500">
              No skills yet. Add them here or via experience blocks.
            </p>
          )}
        </div>
      </div>

      {/* Adjacent skills */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            Adjacent skills
          </span>
          <button
            type="button"
            onClick={addAdjacent}
            className="text-[11px] text-indigo-300 hover:text-indigo-200 flex items-center gap-1"
          >
            <i className="ph ph-plus" /> Add adjacency
          </button>
        </div>
        <div className="space-y-1.5">
          {adjacent.map((item, index) => (
            <div
              key={index}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 rounded-xl bg-canvas border border-borderSubtle p-2"
            >
              <input
                value={item.skill}
                onChange={(event) => updateAdjacent(index, { skill: event.target.value })}
                placeholder="Skill (e.g., GraphQL)"
                className="md:col-span-3 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={item.relatedText}
                onChange={(event) => updateAdjacent(index, { relatedText: event.target.value })}
                placeholder="Related skills (comma-separated)"
                className="md:col-span-5 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={item.note}
                onChange={(event) => updateAdjacent(index, { note: event.target.value })}
                placeholder="Note (optional)"
                className="md:col-span-3 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => setAdjacent((prev) => prev.filter((_, i) => i !== index))}
                className="md:col-span-1 text-zinc-500 hover:text-rose-400 transition-colors flex items-center justify-center"
                aria-label="Remove adjacency"
              >
                <i className="ph ph-trash" />
              </button>
            </div>
          ))}
          {!adjacent.length && (
            <p className="text-xs text-zinc-500">
              None yet. “I know REST deeply, which transfers to GraphQL” — these make adjacent
              claims honest.
            </p>
          )}
        </div>
      </div>

      {/* Growth log */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
            Growth log
          </span>
          <button
            type="button"
            onClick={addGrowth}
            className="text-[11px] text-indigo-300 hover:text-indigo-200 flex items-center gap-1"
          >
            <i className="ph ph-plus" /> Add entry
          </button>
        </div>
        <div className="space-y-1.5">
          {growth.map((item, index) => (
            <div
              key={index}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 rounded-xl bg-canvas border border-borderSubtle p-2"
            >
              <input
                value={item.skill}
                onChange={(event) => updateGrowth(index, { skill: event.target.value })}
                placeholder="Skill (e.g., Kubernetes)"
                className="md:col-span-4 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <select
                value={item.status}
                onChange={(event) =>
                  updateGrowth(index, { status: event.target.value as GrowthStatus })
                }
                className="md:col-span-2 bg-surface border border-borderSubtle rounded-lg px-2 py-1.5 text-xs text-zinc-200 outline-none focus:border-indigo-500"
              >
                {GROWTH_STATUSES.map((status) => (
                  <option key={status} value={status} className="bg-zinc-900">
                    {status}
                  </option>
                ))}
              </select>
              <input
                value={item.note}
                onChange={(event) => updateGrowth(index, { note: event.target.value })}
                placeholder="Note (optional)"
                className="md:col-span-5 bg-surface border border-borderSubtle rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={() => setGrowth((prev) => prev.filter((_, i) => i !== index))}
                className="md:col-span-1 text-zinc-500 hover:text-rose-400 transition-colors flex items-center justify-center"
                aria-label="Remove growth entry"
              >
                <i className="ph ph-trash" />
              </button>
            </div>
          ))}
          {!growth.length && (
            <p className="text-xs text-zinc-500">
              The everyday-upgrading log. Mark something “learned” and it becomes a verified skill
              the tailoring engine can use.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
