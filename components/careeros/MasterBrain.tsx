"use client";

import { useState } from "react";
import {
  deleteProfileBlock,
  saveExperienceBlock,
  savePortfolioLinks,
  saveProfile,
  saveProfileJson,
} from "@/app/actions";
import type { ExperienceBlock, ProfileUI, ToastTone, VerificationStatus } from "@/lib/types";
import SkillProfileEditor from "./SkillProfileEditor";
import { copyText, cn } from "./utils";

type MasterBrainProps = {
  profile: ProfileUI;
  showToast: (message: string, tone?: ToastTone) => void;
  onProfileUpdated: (profile: ProfileUI) => void;
};

type LinkDraft = {
  id: string;
  title: string;
  url: string;
  stackText: string;
  pitch: string;
};

function profileToJson(profile: ProfileUI) {
  return {
    handle: profile.handle,
    name: profile.name,
    headline: profile.headline,
    contact: profile.contact,
    site: profile.site,
    summary: profile.summary,
    education: profile.education,
    workModePreference: profile.workModePreference,
    targetCompensation: profile.targetCompensation,
    portfolioLinks: profile.portfolioLinks,
    experienceBlocks: profile.experienceBlocks,
  };
}

export default function MasterBrain({ profile, showToast, onProfileUpdated }: MasterBrainProps) {
  const [mode, setMode] = useState<"cards" | "json">("cards");
  const [basics, setBasics] = useState(() => ({
    name: profile.name,
    headline: profile.headline,
    contact: profile.contact,
    site: profile.site,
    summary: profile.summary,
    education: profile.education,
    workModePreference: profile.workModePreference,
    targetCompensation: profile.targetCompensation,
  }));
  const [savingBasics, setSavingBasics] = useState(false);
  const [links, setLinks] = useState<LinkDraft[]>(() =>
    profile.portfolioLinks.map((link) => ({
      id: link.id,
      title: link.title,
      url: link.url,
      stackText: link.stack.join(", "),
      pitch: link.pitch,
    })),
  );
  const [savingLinks, setSavingLinks] = useState(false);
  const [newBlock, setNewBlock] = useState<ExperienceBlock>(() => ({
    id: "",
    employer: "",
    title: "",
    employmentType: "",
    startDate: "",
    endDate: null,
    location: "",
    summary: "",
    bullets: [],
    skills: [],
    source: "manual",
    verification: "needs-review",
  }));
  const [editingBlock, setEditingBlock] = useState(false);
  const [savingBlock, setSavingBlock] = useState(false);
  const [jsonText, setJsonText] = useState(() => JSON.stringify(profileToJson(profile), null, 2));
  const [savingJson, setSavingJson] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function updateBasic(field: keyof typeof basics, value: string) {
    setBasics((prev) => ({ ...prev, [field]: value }));
  }

  async function saveBasics() {
    setSavingBasics(true);
    const res = await saveProfile(basics);
    setSavingBasics(false);
    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    showToast("Master profile basics saved.");
  }

  function updateLink(index: number, patch: Partial<LinkDraft>) {
    setLinks((prev) => prev.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  }

  function addLink() {
    setLinks((prev) => [
      ...prev,
      {
        id: `port-${Date.now().toString(36)}`,
        title: "",
        url: "",
        stackText: "",
        pitch: "",
      },
    ]);
  }

  function removeLink(index: number) {
    setLinks((prev) => prev.filter((_, i) => i !== index));
  }

  async function saveLinks() {
    setSavingLinks(true);
    const payload = links.map(({ stackText, ...link }) => ({
      ...link,
      stack: stackText
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    }));
    const res = await savePortfolioLinks(payload);
    setSavingLinks(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    setLinks(
      res.data.portfolioLinks.map((link) => ({
        id: link.id,
        title: link.title,
        url: link.url,
        stackText: link.stack.join(", "),
        pitch: link.pitch,
      })),
    );
    showToast("Portfolio links saved.");
  }

  function setBlockField<K extends keyof ExperienceBlock>(field: K, value: ExperienceBlock[K]) {
    setNewBlock((prev) => ({ ...prev, [field]: value }));
  }

  function resetBlock() {
    setNewBlock({
      id: "",
      employer: "",
      title: "",
      employmentType: "",
      startDate: "",
      endDate: null,
      location: "",
      summary: "",
      bullets: [],
      skills: [],
      source: "manual",
      verification: "needs-review",
    });
    setEditingBlock(false);
  }

  function editBlock(block: ExperienceBlock) {
    setNewBlock(block);
    setEditingBlock(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveBlock() {
    if (!newBlock.title.trim() || !newBlock.bullets.length) {
      showToast("Enter both a job title and at least one achievement bullet.", "amber");
      return;
    }
    setSavingBlock(true);
    const res = await saveExperienceBlock({
      ...(newBlock.id ? { id: newBlock.id } : {}),
      employer: newBlock.employer,
      title: newBlock.title,
      employmentType: newBlock.employmentType,
      startDate: newBlock.startDate,
      endDate: newBlock.endDate,
      location: newBlock.location,
      summary: newBlock.summary,
      bullets: newBlock.bullets,
      skills: newBlock.skills,
      source: newBlock.source || "manual",
      verification: newBlock.verification,
    });
    setSavingBlock(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    resetBlock();
    showToast(editingBlock ? "Experience block updated." : "Added verified block to Master Career Profile!");
  }

  async function removeBlock(id: string) {
    if (!window.confirm("Delete this block from the Master Profile? Existing kit snapshots keep their own copy.")) {
      return;
    }
    setDeletingId(id);
    const res = await deleteProfileBlock(id);
    setDeletingId(null);
    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    showToast("Block removed from Master Brain.");
  }

  function showJson() {
    setJsonText(JSON.stringify(profileToJson(profile), null, 2));
    setMode("json");
  }

  async function copyJson() {
    const copied = await copyText(jsonText);
    showToast(copied ? "Master Profile JSON copied!" : "Could not access the clipboard.", copied ? "indigo" : "amber");
  }

  async function saveJson() {
    setSavingJson(true);
    const res = await saveProfileJson(jsonText);
    setSavingJson(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onProfileUpdated(res.data);
    setJsonText(JSON.stringify(profileToJson(res.data), null, 2));
    showToast("Master Profile JSON saved.");
  }

  return (
    <section className="space-y-5">
      <div className="bg-surface border border-borderSubtle rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-white">
            Master Career Profile (&quot;Master Brain&quot; Source of Truth)
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
            Structured modular blocks stored in Neon Postgres + Prisma. Every tailored CV pulls
            strictly from these verified blocks.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMode("cards")}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-medium border",
              mode === "cards"
                ? "bg-elevated text-white border-borderHover"
                : "text-zinc-400 hover:text-white border-borderSubtle",
            )}
          >
            Modular Blocks
          </button>
          <button
            type="button"
            onClick={showJson}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-medium border",
              mode === "json"
                ? "bg-elevated text-white border-borderHover"
                : "text-zinc-400 hover:text-white border-borderSubtle",
            )}
          >
            Raw Postgres JSON
          </button>
        </div>
      </div>

      {mode === "cards" ? (
        <>
          <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-indigo-400 flex items-center gap-1.5">
              <i className="ph-bold ph-user" /> Identity & Positioning
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={basics.name}
                onChange={(event) => updateBasic("name", event.target.value)}
                placeholder="Full name"
                className="bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
              />
              <input
                value={basics.headline}
                onChange={(event) => updateBasic("headline", event.target.value)}
                placeholder="Headline (e.g., Technical Project Manager)"
                className="bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
              />
              <input
                value={basics.site}
                onChange={(event) => updateBasic("site", event.target.value)}
                placeholder="Website / portfolio URL"
                className="bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={basics.contact}
                onChange={(event) => updateBasic("contact", event.target.value)}
                placeholder="Contact line (location • email • phone)"
                className="bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
              />
              <input
                value={basics.workModePreference}
                onChange={(event) => updateBasic("workModePreference", event.target.value)}
                placeholder="Work mode preference"
                className="bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
              />
              <input
                value={basics.targetCompensation}
                onChange={(event) => updateBasic("targetCompensation", event.target.value)}
                placeholder="Target compensation (e.g., $1k–$2k/mo)"
                className="bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs font-mono text-emerald-300 placeholder-zinc-500 outline-none"
              />
            </div>
            <textarea
              value={basics.summary}
              onChange={(event) => updateBasic("summary", event.target.value)}
              rows={3}
              placeholder="Executive summary used at the top of tailored CVs."
              className="w-full bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl p-3 text-xs text-zinc-200 placeholder-zinc-500 outline-none resize-none"
            />
            <input
              value={basics.education}
              onChange={(event) => updateBasic("education", event.target.value)}
              placeholder="Education line (degree, school, thesis)"
              className="w-full bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={saveBasics}
                disabled={savingBasics}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-medium transition-all flex items-center gap-2"
              >
                <i className={savingBasics ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
                {savingBasics ? "Saving…" : "Save Profile Basics"}
              </button>
            </div>
          </div>

          <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <i className="ph-bold ph-folders" /> Portfolio Links
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Ranked against each JD in Kit Studio. Stack is comma-separated.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addLink}
                  className="px-3 py-1.5 rounded-xl bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 flex items-center gap-1.5"
                >
                  <i className="ph ph-plus" /> Add Link
                </button>
                <button
                  type="button"
                  onClick={saveLinks}
                  disabled={savingLinks}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <i className={savingLinks ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
                  {savingLinks ? "Saving…" : "Save Links"}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {links.map((link, index) => (
                <div
                  key={link.id}
                  className="bg-canvas border border-borderSubtle rounded-xl p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-indigo-400 truncate">{link.id}</span>
                    <button
                      type="button"
                      onClick={() => removeLink(index)}
                      className="text-zinc-500 hover:text-rose-400 transition-colors"
                      aria-label="Remove portfolio link"
                    >
                      <i className="ph ph-trash" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      value={link.title}
                      onChange={(event) => updateLink(index, { title: event.target.value })}
                      placeholder="Project title"
                      className="bg-surface border border-borderSubtle focus:border-indigo-500 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none"
                    />
                    <input
                      value={link.url}
                      onChange={(event) => updateLink(index, { url: event.target.value })}
                      placeholder="https://..."
                      className="bg-surface border border-borderSubtle focus:border-indigo-500 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-200 placeholder-zinc-500 outline-none"
                    />
                  </div>
                  <input
                    value={link.stackText}
                    onChange={(event) => updateLink(index, { stackText: event.target.value })}
                    placeholder="Stack (comma-separated: Next.js, PostgreSQL, Prisma)"
                    className="w-full bg-surface border border-borderSubtle focus:border-indigo-500 rounded-lg px-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none"
                  />
                  <textarea
                    value={link.pitch}
                    onChange={(event) => updateLink(index, { pitch: event.target.value })}
                    rows={2}
                    placeholder="One-line pitch / proof of work."
                    className="w-full bg-surface border border-borderSubtle focus:border-indigo-500 rounded-lg p-2.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none resize-none"
                  />
                </div>
              ))}
              {!links.length && (
                <p className="text-xs text-zinc-500">
                  No portfolio links yet. Add 2–4 proof-of-work links so Kit Studio can rank them.
                </p>
              )}
            </div>
          </div>

          <SkillProfileEditor
            profile={profile}
            showToast={showToast}
            onProfileUpdated={onProfileUpdated}
          />

          <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-1 flex items-center gap-1.5">
              <i className="ph-bold ph-plus-circle" /> {editingBlock ? "Edit Experience Block" : "Add New Experience Block"}
            </div>
            <p className="text-[11px] text-zinc-500 mb-3">
              One role per block, with all of its achievements as separate bullets. Never split a
              role into several blocks.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={newBlock.title}
                onChange={(event) => setBlockField("title", event.target.value)}
                placeholder="Job title (e.g., Technical Project Manager)"
                className="bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.employer}
                onChange={(event) => setBlockField("employer", event.target.value)}
                placeholder="Employer / organization"
                className="bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.employmentType}
                onChange={(event) => setBlockField("employmentType", event.target.value)}
                placeholder="Employment type (Full-time, Contract…)"
                className="bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.startDate}
                onChange={(event) => setBlockField("startDate", event.target.value)}
                placeholder="Start date (e.g., 2023-01)"
                className="bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.endDate ?? ""}
                onChange={(event) => setBlockField("endDate", event.target.value || null)}
                placeholder="End date (blank = Present)"
                className="bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.location}
                onChange={(event) => setBlockField("location", event.target.value)}
                placeholder="Location / Remote"
                className="bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.skills.join(", ")}
                onChange={(event) =>
                  setBlockField(
                    "skills",
                    event.target.value
                      .split(",")
                      .map((skill) => skill.trim())
                      .filter(Boolean),
                  )
                }
                placeholder="Skills / technologies (comma-separated)"
                className="sm:col-span-2 bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <input
                value={newBlock.source}
                onChange={(event) => setBlockField("source", event.target.value)}
                placeholder="Source / verification link"
                className="sm:col-span-3 bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500"
              />
              <textarea
                value={newBlock.summary}
                onChange={(event) => setBlockField("summary", event.target.value)}
                rows={2}
                placeholder="Role summary — one line on what this role was."
                className="sm:col-span-3 bg-canvas border border-borderSubtle rounded-xl p-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500 resize-none"
              />
              <textarea
                value={newBlock.bullets.join("\n")}
                onChange={(event) =>
                  setBlockField(
                    "bullets",
                    event.target.value.split("\n").map((line) => line.replace(/^[-•*]\s*/, "").trim()).filter(Boolean),
                  )
                }
                rows={4}
                placeholder={"Achievements / responsibilities — one per line.\nAction + Context + Metric, e.g. Shipped releases 40% faster."}
                className="sm:col-span-3 bg-canvas border border-borderSubtle rounded-xl p-2.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-indigo-500 resize-none"
              />
              <div className="sm:col-span-3 flex items-center gap-3">
                <label className="text-xs text-zinc-400 flex items-center gap-2">
                  Verification
                  <select
                    value={newBlock.verification}
                    onChange={(event) =>
                      setBlockField("verification", event.target.value as VerificationStatus)
                    }
                    className="bg-canvas border border-borderSubtle rounded-lg px-2 py-1.5 text-xs text-zinc-200 outline-none focus:border-indigo-500"
                  >
                    <option value="verified">Verified</option>
                    <option value="needs-review">Needs review</option>
                    <option value="unverified">Unverified</option>
                  </select>
                </label>
                <span className="text-[11px] text-zinc-500">
                  Fact-lock only blocks facts that trace back to these roles, so mark sources honestly.
                </span>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-end gap-2">
              {editingBlock && (
                <button
                  type="button"
                  onClick={resetBlock}
                  className="px-3 py-1.5 rounded-xl bg-elevated border border-borderSubtle text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel edit
                </button>
              )}
              <button
                type="button"
                onClick={saveBlock}
                disabled={savingBlock}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-medium transition-all flex items-center gap-2"
              >
                <i className={savingBlock ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
                {savingBlock ? "Saving…" : editingBlock ? "Save Changes" : "Save Block to Master Brain"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.experienceBlocks.map((block) => (
              <div
                key={block.id}
                className="bg-surface border border-borderSubtle rounded-2xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono text-indigo-400">{block.id}</span>
                    <h3 className="text-sm sm:text-base font-semibold text-white">
                      {block.title}{" "}
                      {block.employer && (
                        <span className="text-zinc-400 font-normal">@ {block.employer}</span>
                      )}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono text-zinc-500 bg-canvas px-2 py-0.5 rounded border border-borderSubtle">
                      {block.period ||
                        [block.startDate, block.endDate ?? "Present"].filter(Boolean).join(" – ")}
                    </span>
                    <button
                      type="button"
                      onClick={() => editBlock(block)}
                      className="text-zinc-500 hover:text-indigo-400 transition-colors"
                      aria-label={`Edit ${block.title}`}
                    >
                      <i className="ph ph-pencil" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeBlock(block.id)}
                      disabled={deletingId === block.id}
                      className="text-zinc-500 hover:text-rose-400 transition-colors disabled:opacity-50"
                      aria-label={`Delete ${block.title}`}
                    >
                      <i className={deletingId === block.id ? "ph ph-circle-notch animate-spin" : "ph ph-trash"} />
                    </button>
                  </div>
                </div>
                {block.summary && (
                  <p className="text-xs text-zinc-300 leading-relaxed">{block.summary}</p>
                )}
                <ul className="space-y-1.5 list-disc list-outside ml-4 text-xs text-zinc-300 leading-relaxed">
                  {block.bullets.map((bullet, index) => (
                    <li key={index}>{bullet}</li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-borderSubtle">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono border ${
                      block.verification === "verified"
                        ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                        : block.verification === "needs-review"
                          ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                          : "bg-zinc-800 text-zinc-400 border-borderSubtle"
                    }`}
                  >
                    {block.verification}
                  </span>
                  {block.skills.map((skill) => (
                    <span
                      key={skill}
                      className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-canvas text-zinc-400 border border-borderSubtle"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {!profile.experienceBlocks.length && (
            <div className="bg-surface border border-borderSubtle rounded-2xl p-8 text-center space-y-2">
              <p className="text-sm text-zinc-300 font-medium">No verified blocks yet.</p>
              <p className="text-xs text-zinc-500">
                Add your first role or project above. Fit scoring and CV drafts stay empty until the
                Master Brain has facts to work from.
              </p>
            </div>
          )}
        </>
      ) : (
        <div className="bg-surface border border-borderSubtle rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-mono text-emerald-400">
              prisma.profile.findUnique({`{ where: { handle: "${profile.handle}" } }`})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyJson}
                className="px-3 py-1 rounded-lg bg-elevated border border-borderSubtle text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Copy JSON
              </button>
              <button
                type="button"
                onClick={saveJson}
                disabled={savingJson}
                className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-xs text-white font-medium flex items-center gap-1.5"
              >
                <i className={savingJson ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
                {savingJson ? "Saving…" : "Save JSON"}
              </button>
            </div>
          </div>
          <textarea
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            rows={26}
            spellCheck={false}
            className="w-full bg-canvas border border-borderSubtle rounded-xl p-4 text-xs font-mono text-zinc-300 overflow-x-auto leading-relaxed outline-none focus:border-indigo-500 resize-y"
          />
          <p className="text-[11px] text-zinc-500">
            Edit <span className="font-mono text-zinc-400">experienceBlocks</span> and{" "}
            <span className="font-mono text-zinc-400">portfolioLinks</span> directly. Invalid JSON
            or non-array blocks are rejected without touching the database.
          </p>
        </div>
      )}
    </section>
  );
}
