"use client";

import { useEffect, useState } from "react";
import {
  approveKit,
  regenerateKitSection,
  saveKitEdits,
  tailorJobKit,
  updateJobApplication,
} from "@/app/actions";
import type { JobUI, KitCv, KitSection, KitUI, ProfileUI, ToastTone } from "@/lib/types";
import { JOB_STATUSES, STATUS_STYLES } from "./constants";
import KitChanges from "./KitChanges";
import { addDays, cn, copyText, formatDate } from "./utils";

type KitStudioProps = {
  job: JobUI | undefined;
  profile: ProfileUI;
  showToast: (message: string, tone?: ToastTone) => void;
  onJobUpdated: (job: JobUI) => void;
  onProfileUpdated: (profile: ProfileUI) => void;
  onBack: () => void;
  onOpenBrain: () => void;
  onDirtyChange?: (dirty: boolean) => void;
};

type KitTab = "cv" | "changes" | "portfolio" | "outreach" | "followup" | "apply";

function fitCopy(job: JobUI) {
  if (job.fitScore === null) {
    return {
      label: "Not scored yet",
      detail: "Add experience blocks in Master Brain, then re-ingest the JD to score fit.",
    };
  }
  const gaps = job.missingSkills.length;
  if (job.fitScore >= 9) {
    return {
      label: "High-Probability Match",
      detail: `Strong overlap across ${job.matchedSkills.length} matched skills${gaps ? `, ${gaps} gap(s) flagged` : ""}.`,
    };
  }
  if (job.fitScore >= 8) {
    return {
      label: "Strong Match",
      detail: `${job.matchedSkills.length} matched skills${gaps ? `, ${gaps} gap(s) to address` : ""}.`,
    };
  }
  return {
    label: "Stretch Match",
    detail: `${job.matchedSkills.length} matched skills${gaps ? `, ${gaps} gap(s) flagged` : ""}.`,
  };
}

function RegenerateButton({
  label,
  spinning,
  onClick,
}: {
  label?: string;
  spinning: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={spinning}
      title={`Regenerate ${label ?? "this field"}`}
      className="px-2 py-0.5 rounded-md bg-indigo-600/15 hover:bg-indigo-600/25 border border-indigo-500/30 text-[11px] text-indigo-300 flex items-center gap-1 transition-colors disabled:opacity-60"
    >
      <i className={spinning ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
      {label ?? "Regenerate"}
    </button>
  );
}

export default function KitStudio({
  job,
  profile,
  showToast,
  onJobUpdated,
  onProfileUpdated,
  onBack,
  onOpenBrain,
  onDirtyChange,
}: KitStudioProps) {
  const [tab, setTab] = useState<KitTab>("cv");
  const [selectedKitId, setSelectedKitId] = useState<number | null>(job?.latestKit?.id ?? null);
  const [coverLetter, setCoverLetter] = useState("");
  const [portfolioAngle, setPortfolioAngle] = useState("");
  const [dm, setDm] = useState("");
  const [followUp5, setFollowUp5] = useState("");
  const [followUp12, setFollowUp12] = useState("");
  const [saving, setSaving] = useState(false);
  const [tailoring, setTailoring] = useState(false);
  const [approving, setApproving] = useState(false);
  const [applying, setApplying] = useState(false);
  const [day5Sent, setDay5Sent] = useState(false);
  const [day12Sent, setDay12Sent] = useState(false);
  const [applicationUrl, setApplicationUrl] = useState(job?.applicationUrl ?? "");
  const [applicationReference, setApplicationReference] = useState(job?.applicationReference ?? "");
  const [applicationMethod, setApplicationMethod] = useState(job?.applicationMethod ?? "");
  const [editableCv, setEditableCv] = useState<KitCv>(
    () => job?.latestKit?.cv ?? job?.draftCv ?? { blocks: [] },
  );
  const [regenerating, setRegenerating] = useState<string | null>(null);

  // Sync editable copy fields whenever the selected kit version changes.
  useEffect(() => {
    if (!job) return;
    const kit = job.kits.find((item) => item.id === selectedKitId) ?? job.latestKit;
    setCoverLetter(kit?.coverLetter ?? "");
    setPortfolioAngle(kit?.portfolioAngle ?? "");
    setDm(kit?.dm ?? "");
    setFollowUp5(kit?.followUp5 ?? "");
    setFollowUp12(kit?.followUp12 ?? "");
    setEditableCv(kit?.cv ?? job.draftCv ?? { blocks: [] });
  }, [selectedKitId, job]);

  const selectedKitPre: KitUI | null = job
    ? (job.kits.find((item) => item.id === selectedKitId) ?? job.latestKit)
    : null;

  // Report unsaved edits (for the header reload guard).
  useEffect(() => {
    if (!onDirtyChange) return;
    if (!job) {
      onDirtyChange(false);
      return;
    }
    const kit = selectedKitPre ?? job.latestKit;
    const cvEdited = !!kit && JSON.stringify(editableCv) !== JSON.stringify(kit.cv ?? null);
    const edited =
      !!kit &&
      (coverLetter !== (kit.coverLetter ?? "") ||
        portfolioAngle !== (kit.portfolioAngle ?? "") ||
        dm !== (kit.dm ?? "") ||
        followUp5 !== (kit.followUp5 ?? "") ||
        followUp12 !== (kit.followUp12 ?? "") ||
        cvEdited);
    onDirtyChange(edited);
  }, [onDirtyChange, job, selectedKitPre, coverLetter, portfolioAngle, dm, followUp5, followUp12, editableCv]);

  if (!job) {
    return (
      <section className="bg-surface border border-borderSubtle rounded-2xl p-10 text-center space-y-3">
        <i className="ph ph-magic-wand text-3xl text-indigo-400" />
        <h2 className="text-lg font-semibold text-white">No job selected</h2>
        <p className="text-sm text-zinc-400">
          Ingest a role first, then open it from the Job Vault to build an application kit.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
        >
          Go to Job Vault
        </button>
      </section>
    );
  }

  const selectedKit = selectedKitPre;
  const analysis = selectedKit?.analysis ?? null;
  const cv = selectedKit?.cv ?? job.draftCv;
  const blocks = cv.blocks.flatMap((cvBlock) => {
    const block = profile.experienceBlocks.find((item) => item.id === cvBlock.blockId);
    return block ? [{ cvBlock, block }] : [];
  });
  const skills = cv.skills?.length ? cv.skills : job.matchedSkills;
  const skillMatches = analysis?.skillMatches?.length ? analysis.skillMatches : job.skillMatches;
  const adjacentTerms = skillMatches
    .filter((match) => match.kind === "adjacent")
    .map((match) => match.skill);
  const learnableTerms = skillMatches
    .filter((match) => match.learnable && match.kind !== "matched")
    .map((match) => match.skill);
  const editableBlocks = editableCv.blocks.flatMap((cvBlock) => {
    const block = profile.experienceBlocks.find((item) => item.id === cvBlock.blockId);
    return block ? [{ cvBlock, block }] : [];
  });
  const editableSkillsText = (editableCv.skills ?? []).join(", ");
  const fit = fitCopy(job);
  const baseDate = job.appliedAt ?? job.createdAt;
  const due5 = addDays(baseDate, 5);
  const due12 = addDays(baseDate, 12);

  const portfolioTerms = Array.from(
    new Set([...job.matchedSkills, ...job.role.split(/\s+/)]),
  )
    .map((term) => term.toLowerCase())
    .filter((term) => term.length > 2);

  const rankedPortfolio = profile.portfolioLinks
    .map((link, index) => {
      const haystack = `${link.title} ${link.stack.join(" ")} ${link.pitch}`.toLowerCase();
      const score = portfolioTerms.reduce(
        (total, term) => total + (haystack.includes(term) ? 1 : 0),
        0,
      );
      return { ...link, score, originalIndex: index };
    })
    .sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex);

  async function saveKit() {
    setSaving(true);
    const res = await saveKitEdits(
      job!.id,
      {
        coverLetter,
        portfolioAngle,
        dm,
        followUp5,
        followUp12,
        cv: editableCv,
      },
      selectedKit?.id,
    );
    setSaving(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }

    onJobUpdated(res.data);
    setSelectedKitId(res.data.latestKit?.id ?? null);
    showToast(
      selectedKit?.status === "Approved"
        ? `Approved v${selectedKit.version} is untouched; saved a new draft v${res.data.latestKit?.version}.`
        : `Saved draft v${res.data.latestKit?.version} for ${job!.company}.`,
    );
  }

  function updateCvHeadline(value: string) {
    setEditableCv((prev) => ({ ...prev, headline: value }));
  }

  function updateCvSummary(value: string) {
    setEditableCv((prev) => ({ ...prev, summary: value }));
  }

  function updateCvSkills(value: string) {
    const skills = value
      .split(",")
      .map((skill) => skill.trim())
      .filter(Boolean);
    setEditableCv((prev) => ({ ...prev, skills }));
  }

  function updateCvBullet(blockId: string, src: number, text: string) {
    setEditableCv((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) =>
        b.blockId === blockId
          ? { ...b, bullets: b.bullets.map((bt) => (bt.src === src ? { ...bt, text } : bt)) }
          : b,
      ),
    }));
  }

  async function regenerateSection(section: KitSection, blockId?: string) {
    if (!selectedKit) {
      showToast("Tailor a kit first.", "amber");
      return;
    }
    const key = section === "block" ? `block:${blockId}` : section;
    setRegenerating(key);
    const res = await regenerateKitSection(job!.id, selectedKit.id, section, blockId);
    setRegenerating(null);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }

    if (res.data.cv) {
      setEditableCv(res.data.cv);
      showToast("Regenerated. Review it, then save.");
    } else if (res.data.text !== undefined) {
      if (section === "letter") setCoverLetter(res.data.text);
      else if (section === "portfolio") setPortfolioAngle(res.data.text);
      else if (section === "dm") setDm(res.data.text);
      else if (section === "followUp5") setFollowUp5(res.data.text);
      else if (section === "followUp12") setFollowUp12(res.data.text);
      showToast("Regenerated. Review it, then save.");
    }
  }

  async function runTailor() {
    setTailoring(true);
    showToast("Tailoring with AI… (usually a few seconds, up to ~30s on free tiers).", "indigo");
    const res = await tailorJobKit(job!.id, "ai");
    setTailoring(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onJobUpdated(res.data.job);
    setSelectedKitId(res.data.kit.id);

    const meta = res.data.meta;
    if (meta.provider) {
      showToast(
        meta.fallbacks.length
          ? `Draft v${res.data.kit.version} generated via ${meta.provider} (fell back from ${meta.fallbacks.join(", ")}).`
          : `Draft v${res.data.kit.version} generated via ${meta.provider}. Review it, then approve.`,
        "green",
      );
    } else {
      showToast(
        `No AI provider available — used the deterministic draft v${res.data.kit.version}. Review the warnings.`,
        "amber",
      );
    }
  }

  async function approveSelected() {
    if (!selectedKit) return;
    setApproving(true);
    const res = await approveKit(job!.id, selectedKit.id);
    setApproving(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onJobUpdated(res.data);
    showToast(`Approved kit v${selectedKit.version}. It is now the application document.`);
  }

  async function changeStatus(status: string) {
    const res = await updateJobApplication(job!.id, {
      status,
      ...(status === "Applied"
        ? { appliedKitId: selectedKit?.id ?? null, allowWithoutKit: false }
        : {}),
      applicationUrl,
      applicationReference,
      applicationMethod,
    });
    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onJobUpdated(res.data);
    showToast(`Updated Job #${job!.id} (${job!.company}) → ${status}`);
  }

  async function saveApplication() {
    setApplying(true);
    const res = await updateJobApplication(job!.id, {
      applicationUrl,
      applicationReference,
      applicationMethod,
      appliedKitId: selectedKit?.id ?? job!.appliedKitId,
    });
    setApplying(false);

    if (!res.ok) {
      showToast(res.error, "amber");
      return;
    }
    onJobUpdated(res.data);
    showToast("Application submission recorded.");
  }

  const pdfHref = selectedKit
    ? `/jobs/${job.id}/cv/download?kitId=${selectedKit.id}`
    : null;

  async function copyPrompt() {
    const prompt = `Tailor an application kit for job #${job!.id} (${job!.role} @ ${job!.company}).

1. Call get_master_profile to load my verified blocks.
2. Call get_job with job_id ${job!.id} to read the JD, keywords, gaps, and fit score.
3. Draft cv = { headline, summary, skills: string[], blocks: [{ blockId, bullets: [{ text, src }] }] } using ONLY facts from the master profile. Rephrase master bullet #src and never add new numbers.
4. Write coverLetter, portfolioAngle, dm (3 sentences), followUp5, and followUp12.
5. Call save_application_kit with job_id ${job!.id} and the kit.

Guardrails: zero hallucinations, action + context + metric, ATS single-column layout. The fact-lock will reject new numbers that are not in the source bullet.`;

    const copied = await copyText(prompt);
    showToast(
      copied
        ? "MCP tailoring prompt copied. Paste it into your MCP-connected AI client."
        : "Could not access the clipboard.",
      copied ? "indigo" : "amber",
    );
  }

  async function copyValue(label: string, value: string) {
    const copied = await copyText(value);
    showToast(
      copied ? `${label} copied to clipboard.` : "Could not access the clipboard.",
      copied ? "indigo" : "amber",
    );
  }

  function printCv() {
    if (tab !== "cv") {
      setTab("cv");
      window.setTimeout(() => window.print(), 200);
      return;
    }
    window.print();
  }

  const tabs: Array<{ id: KitTab; label: string; icon: string; iconColor: string }> = [
    { id: "cv", label: "Tailored CV (ATS PDF)", icon: "ph ph-file-pdf", iconColor: "text-indigo-400" },
    { id: "changes", label: "Changes", icon: "ph ph-git-diff", iconColor: "text-lime-400" },
    { id: "portfolio", label: "Portfolio Highlights", icon: "ph ph-folders", iconColor: "text-emerald-400" },
    { id: "outreach", label: "Cover Letter & LinkedIn DM", icon: "ph ph-paper-plane-tilt", iconColor: "text-sky-400" },
    { id: "followup", label: "Follow-Up Sequence (Day 5 / 12)", icon: "ph ph-envelope-open", iconColor: "text-amber-400" },
    { id: "apply", label: "Apply & Track", icon: "ph ph-check-circle", iconColor: "text-rose-400" },
  ];

  return (
    <section className="space-y-5">
      <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 bg-elevated px-2 py-1 rounded-lg border border-borderSubtle"
              >
                <i className="ph ph-arrow-left" /> Vault
              </button>
              <span className="text-xs font-mono text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20">
                JOB #{job.id}
              </span>
              <h1 className="text-lg sm:text-xl font-semibold text-white">{job.role}</h1>
              <span className="text-zinc-500">@</span>
              <span className="text-base sm:text-lg font-medium text-zinc-200">{job.company}</span>
              <span
                className={cn(
                  "px-2 py-0.5 rounded-md text-[11px] font-medium border",
                  STATUS_STYLES[job.status] ?? STATUS_STYLES.Saved,
                )}
              >
                {job.status}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400 pt-1">
              <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-mono">
                {job.workMode}
              </span>
              {job.salary && <span className="font-mono text-emerald-400">{job.salary}</span>}
              <span>•</span>
              <span>
                {job.appliedAt
                  ? `Applied: ${formatDate(job.appliedAt)} (${job.daysSinceApplied}d ago)`
                  : `Saved: ${formatDate(job.createdAt)}`}
              </span>
              {job.url && (
                <>
                  <span>•</span>
                  <a
                    href={job.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-400 hover:underline flex items-center gap-1"
                  >
                    Source JD <i className="ph ph-arrow-up-right" />
                  </a>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 bg-canvas border border-borderSubtle rounded-xl px-2.5 py-1.5">
              <span className="text-[11px] text-zinc-400">Status:</span>
              <select
                value={job.status}
                onChange={(event) => changeStatus(event.target.value)}
                className="bg-transparent text-xs font-medium text-white outline-none cursor-pointer"
              >
                {JOB_STATUSES.map((status) => (
                  <option key={status} value={status} className="bg-zinc-900">
                    {status}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={runTailor}
              disabled={tailoring}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs sm:text-sm font-medium shadow-lg shadow-indigo-600/20 transition-all flex items-center gap-2"
            >
              <i className={tailoring ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
              {tailoring ? "Tailoring…" : "Tailor Kit"}
            </button>

            <button
              type="button"
              onClick={saveKit}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-medium shadow-lg shadow-emerald-600/20 transition-all flex items-center gap-2"
            >
              <i className={saving ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
              {saving ? "Saving…" : "Save as Draft"}
            </button>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-borderSubtle flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-xs text-zinc-400">
              <span className="whitespace-nowrap">Kit version:</span>
              <select
                value={selectedKit?.id ?? ""}
                onChange={(event) => setSelectedKitId(Number(event.target.value) || null)}
                className="bg-canvas border border-borderSubtle rounded-lg px-2 py-1.5 text-xs font-mono text-white outline-none focus:border-indigo-500"
              >
                {(job.kits.length ? job.kits : []).map((kit) => (
                  <option key={kit.id} value={kit.id} className="bg-zinc-900">
                    v{kit.version} · {kit.status}
                    {kit.approvedAt ? ` · ${formatDate(kit.approvedAt)}` : ""}
                    {kit.generationMode ? ` · ${kit.generationMode}` : ""}
                  </option>
                ))}
              </select>
            </label>

            {selectedKit && (
              <span
                className={cn(
                  "px-2 py-1 rounded-md text-[11px] font-medium border",
                  selectedKit.status === "Approved"
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                    : "bg-amber-500/15 text-amber-300 border-amber-500/30",
                )}
              >
                {selectedKit.status === "Approved" ? "Approved" : "Draft — review before applying"}
              </span>
            )}

            <div className="flex-1" />

            {selectedKit && selectedKit.status !== "Approved" && (
              <button
                type="button"
                onClick={approveSelected}
                disabled={approving}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <i className={approving ? "ph ph-circle-notch animate-spin" : "ph-bold ph-check"} />
                Approve v{selectedKit.version}
              </button>
            )}

            {pdfHref && (
              <a
                href={pdfHref}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
              >
                <i className="ph-bold ph-file-pdf" />
                Download v{selectedKit?.version} PDF
              </a>
            )}
          </div>

          {selectedKit && analysis && (
            <div className="rounded-xl bg-canvas border border-borderSubtle p-3.5 space-y-2 text-xs">
              <div className="flex items-center gap-2 text-zinc-300 font-semibold">
                <i className="ph-bold ph-question text-indigo-400" />
                Why this CV was tailored
                {analysis.inheritedFrom && (
                  <span className="font-mono text-[11px] text-zinc-500">
                    (draft of v{analysis.inheritedFrom.version})
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
                <div>
                  <span className="text-zinc-500">Matched skills: </span>
                  <span className="text-emerald-300">
                    {analysis.matchedSkills.length ? analysis.matchedSkills.join(", ") : "—"}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500">Missing (never claimed): </span>
                  <span className="text-amber-300">
                    {analysis.missingQualifications.length
                      ? analysis.missingQualifications.join(", ")
                      : "none"}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500">Adjacent (transferable): </span>
                  <span className="text-indigo-300">
                    {adjacentTerms.length ? adjacentTerms.join(", ") : "none"}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500">Learnable quick wins: </span>
                  <span className="text-lime-300">
                    {learnableTerms.length ? learnableTerms.join(", ") : "none"}
                  </span>
                </div>
              </div>
              {analysis.selectedBlocks.length > 0 && (
                <div className="space-y-1">
                  <span className="text-zinc-500">Why these roles were selected:</span>
                  <ul className="space-y-0.5 list-disc list-outside ml-4 text-zinc-400">
                    {analysis.selectedBlocks.map((block) => (
                      <li key={block.blockId}>
                        <span className="text-zinc-200">{block.title}</span>
                        {block.employer ? ` @ ${block.employer}` : ""} — {block.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {analysis.omittedBlocks.length > 0 && (
                <div>
                  <span className="text-zinc-500">Omitted experience: </span>
                  <span className="text-zinc-400">
                    {analysis.omittedBlocks.map((block) => block.title).join(", ")}
                  </span>
                </div>
              )}
              {analysis.warnings.length > 0 && (
                <div className="space-y-0.5">
                  <span className="text-zinc-500">Warnings:</span>
                  <ul className="list-disc list-outside ml-4 text-amber-300/80">
                    {analysis.warnings.map((warning, index) => (
                      <li key={index}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
              {analysis.diff && analysis.diff.length > 0 && (
                <div className="pt-2 border-t border-borderSubtle space-y-1">
                  <span className="text-zinc-500">Changes from {analysis.inheritedFrom ? `v${analysis.inheritedFrom.version}` : "the previous version"}:</span>
                  {analysis.diff.map((entry) => (
                    <div key={entry.field} className="text-zinc-400">
                      <span className="text-indigo-300 font-medium">{entry.field}:</span>{" "}
                      <span className="line-through text-zinc-500">{entry.before}</span> →{" "}
                      <span>{entry.after}</span>
                    </div>
                  ))}
                </div>
              )}
              {analysis.factLock && (
                <div className="pt-1 text-zinc-500 font-mono text-[11px]">
                  Fact-lock: {analysis.factLock.passed ? "passed" : "failed"} · verifier{" "}
                  {analysis.factLock.verifier}
                  {analysis.factLock.retries ? ` · ${analysis.factLock.retries} retries` : ""}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 pt-4 border-t border-borderSubtle">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-borderSubtle text-zinc-400">
              <i className="ph-bold ph-shield-check text-indigo-400" />
              <span>1. Fact lock: every bullet traces to a Master Brain block</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-borderSubtle text-zinc-400">
              <i className="ph-bold ph-check-circle text-emerald-400" />
              <span>2. Impact-first: action + context + metric</span>
            </div>
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-canvas border border-borderSubtle text-zinc-400">
              <i className="ph-bold ph-stack text-amber-400" />
              <span>3. Immutable snapshots: each save is a new kit version</span>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-borderSubtle flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-sm font-semibold whitespace-nowrap">
              Fit Score: {job.fitScore ?? "—"} / 10
            </div>
            <div className="text-xs text-zinc-400">
              <span className="text-zinc-200 font-medium">{fit.label}:</span> {fit.detail}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {job.matchedSkills.map((skill) => (
              <span
                key={skill}
                className="px-2 py-0.5 rounded-md text-[11px] bg-emerald-500/10 text-emerald-300 border border-emerald-500/20"
              >
                ✓ {skill}
              </span>
            ))}
            {job.missingSkills.map((gap) => (
              <span
                key={gap}
                className="px-2 py-0.5 rounded-md text-[11px] bg-amber-500/10 text-amber-300 border border-amber-500/20"
              >
                ! Flag: {gap}
              </span>
            ))}
            {adjacentTerms.map((skill) => (
              <span
                key={skill}
                className="px-2 py-0.5 rounded-md text-[11px] bg-indigo-500/10 text-indigo-300 border border-indigo-500/20"
              >
                ≈ Adjacent: {skill}
              </span>
            ))}
            {learnableTerms.map((skill) => (
              <span
                key={skill}
                className="px-2 py-0.5 rounded-md text-[11px] bg-lime-500/10 text-lime-300 border border-lime-500/20"
              >
                + Learn: {skill}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderSubtle pb-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-2 whitespace-nowrap border",
                tab === item.id
                  ? "bg-elevated text-white border-borderHover"
                  : "text-zinc-400 hover:text-zinc-200 border-transparent",
              )}
            >
              <i className={cn(item.icon, item.iconColor)} />
              {item.label}
            </button>
          ))}
        </div>

        {pdfHref ? (
          <a
            href={pdfHref}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium shadow-md shadow-emerald-600/20 transition-all flex items-center gap-1.5"
          >
            <i className="ph-bold ph-file-pdf" />
            Download {selectedKit?.status === "Approved" ? "Approved" : "Draft"} PDF
          </a>
        ) : (
          <button
            type="button"
            onClick={printCv}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium shadow-md shadow-emerald-600/20 transition-all flex items-center gap-1.5"
          >
            <i className="ph-bold ph-printer" />
            Print / Save ATS PDF
          </button>
        )}
      </div>

      {tab === "cv" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400 px-1">
            <span>Edit the preview below, then save. Fact-lock re-checks every bullet on save.</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-indigo-400 whitespace-nowrap">
                {selectedKit
                  ? `Snapshot v${selectedKit.version} // ${selectedKit.status === "Approved" ? "Approved & locked" : "Draft (review)"}`
                  : "Draft preview // from Master Profile"}
              </span>
              <button
                type="button"
                onClick={() => regenerateSection("cv")}
                disabled={regenerating === "cv"}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-medium flex items-center gap-1.5"
              >
                <i className={regenerating === "cv" ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
                Regenerate CV
              </button>
            </div>
          </div>

          <div
            id="printable-cv-sheet"
            className="bg-white text-zinc-900 rounded-xl shadow-2xl max-w-4xl mx-auto p-6 sm:p-10 border border-zinc-200"
          >
            <div className="border-b-2 border-zinc-900 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div className="flex-1">
                <h2 className="text-2xl font-bold tracking-tight text-zinc-950 uppercase">
                  {profile.name} — {job.role}
                </h2>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    value={editableCv.headline ?? ""}
                    onChange={(event) => updateCvHeadline(event.target.value)}
                    placeholder="Headline (e.g., Senior Technical Project Manager • delivery)"
                    className="w-full text-sm font-medium text-indigo-700 bg-transparent border-b border-dashed border-indigo-300 focus:border-indigo-600 outline-none"
                  />
                  <RegenerateButton
                    spinning={regenerating === "headline"}
                    onClick={() => regenerateSection("headline")}
                  />
                </div>
              </div>
              <div className="text-xs text-zinc-600 sm:text-right font-mono space-y-0.5">
                {profile.contact && <div>{profile.contact}</div>}
                {profile.site && <div>{profile.site}</div>}
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Executive Summary
                </h3>
                <RegenerateButton
                  spinning={regenerating === "summary"}
                  onClick={() => regenerateSection("summary")}
                />
              </div>
              <textarea
                value={editableCv.summary ?? ""}
                onChange={(event) => updateCvSummary(event.target.value)}
                rows={3}
                placeholder="Professional summary…"
                className="w-full text-xs sm:text-sm leading-relaxed text-zinc-800 bg-transparent outline-none focus:bg-indigo-50/40 rounded px-1 resize-none"
              />
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  Core Competencies & Technical Stack
                </h3>
                <RegenerateButton
                  spinning={regenerating === "skills"}
                  onClick={() => regenerateSection("skills")}
                />
              </div>
              <input
                value={editableSkillsText}
                onChange={(event) => updateCvSkills(event.target.value)}
                placeholder="Scrum, Jira, PostgreSQL, Next.js"
                className="w-full text-xs text-zinc-800 leading-relaxed bg-transparent border-b border-dashed border-zinc-200 focus:border-indigo-500 outline-none"
              />
            </div>

            <div className="mt-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 border-b border-zinc-200 pb-1 mb-3">
                Relevant Experience & Technical Projects
              </h3>
              {editableBlocks.length ? (
                <div className="space-y-4">
                  {editableBlocks.map(({ cvBlock, block }) => (
                    <div key={cvBlock.blockId}>
                      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                        <div className="text-xs sm:text-sm font-bold text-zinc-900">
                          {block.title} —{" "}
                          <span className="text-indigo-700">{block.employer}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-[11px] font-mono text-zinc-500">
                            {block.period || [block.startDate, block.endDate ?? "Present"].filter(Boolean).join(" – ")}
                          </div>
                          <RegenerateButton
                            spinning={regenerating === `block:${cvBlock.blockId}`}
                            onClick={() => regenerateSection("block", cvBlock.blockId)}
                          />
                        </div>
                      </div>
                      {block.summary && (
                        <div className="mt-0.5 text-xs text-zinc-600">{block.summary}</div>
                      )}
                      <ul className="mt-1.5 space-y-1">
                        {cvBlock.bullets.map((bullet, index) => (
                          <li key={index} className="flex items-start gap-2">
                            <span className="text-zinc-400 select-none mt-1">•</span>
                            <textarea
                              value={bullet.text}
                              onChange={(event) =>
                                updateCvBullet(cvBlock.blockId, bullet.src, event.target.value)
                              }
                              rows={2}
                              className="flex-1 text-xs text-zinc-800 leading-relaxed bg-transparent outline-none focus:bg-indigo-50/40 rounded px-1 resize-y"
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-zinc-500 space-y-2">
                  <p>No experience blocks yet.</p>
                  <button
                    type="button"
                    onClick={onOpenBrain}
                    className="text-indigo-700 font-medium hover:underline"
                  >
                    Add verified blocks in Master Brain →
                  </button>
                </div>
              )}
            </div>

            {profile.education && (
              <div className="mt-5 pt-3 border-t border-zinc-200">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Education & Research
                </h3>
                <div className="text-xs text-zinc-700">{profile.education}</div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 px-1">
            <span className="text-[11px] text-zinc-500">
              Edits are saved as a new draft version; the approved kit is never changed.
            </span>
            <button
              type="button"
              onClick={saveKit}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-2"
            >
              <i className={saving ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
              {saving ? "Saving…" : "Save CV changes"}
            </button>
          </div>
        </div>
      )}

      {tab === "changes" && (
        <KitChanges
          job={job}
          analysis={analysis}
          profile={profile}
          showToast={showToast}
          onProfileUpdated={onProfileUpdated}
          onOpenBrain={onOpenBrain}
        />
      )}

      {tab === "portfolio" && (
        <div className="space-y-4">
          <div className="bg-surface border border-borderSubtle rounded-2xl p-4 sm:p-5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Portfolio Angle</h3>
                <p className="text-xs text-zinc-400">
                  Which projects to lead with and why — saved with the kit.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => regenerateSection("portfolio")}
                  disabled={regenerating === "portfolio"}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs text-indigo-300 flex items-center gap-1.5 transition-colors"
                >
                  <i className={regenerating === "portfolio" ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={() => copyValue("Portfolio angle", portfolioAngle)}
                  className="px-3 py-1.5 rounded-lg bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
                >
                  <i className="ph ph-copy" /> Copy
                </button>
              </div>
            </div>
            <textarea
              value={portfolioAngle}
              onChange={(event) => setPortfolioAngle(event.target.value)}
              rows={2}
              placeholder="Lead with Birrwise + Aspio QA MCP because the JD prioritizes AI tooling and PostgreSQL ownership."
              className="w-full bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl p-3 text-xs sm:text-sm text-zinc-200 leading-relaxed outline-none resize-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {rankedPortfolio.map((item, index) => (
              <div
                key={item.id}
                className="bg-surface border border-borderSubtle rounded-2xl p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 whitespace-nowrap">
                      RANK #{index + 1} RELEVANCE
                    </span>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                      >
                        Open <i className="ph ph-arrow-up-right" />
                      </a>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">{item.pitch}</p>
                </div>
                <div className="space-y-3 pt-2 border-t border-borderSubtle">
                  <div className="flex flex-wrap gap-1.5">
                    {item.stack.map((tech) => (
                      <span
                        key={tech}
                        className="px-2 py-0.5 rounded bg-canvas text-[11px] font-mono text-zinc-300 border border-borderSubtle"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyValue("Talking point", `${item.title}: ${item.pitch} (${item.url})`)
                    }
                    className="w-full py-1.5 rounded-xl bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 transition-colors"
                  >
                    Copy Talking Point
                  </button>
                </div>
              </div>
            ))}
          </div>

          {!rankedPortfolio.length && (
            <div className="bg-surface border border-borderSubtle rounded-2xl p-8 text-center space-y-2">
              <p className="text-sm text-zinc-300 font-medium">No portfolio links yet.</p>
              <p className="text-xs text-zinc-500">
                Add them in Master Brain → Portfolio Links (or Raw JSON), then rank them here per
                job.
              </p>
              <button
                type="button"
                onClick={onOpenBrain}
                className="px-3 py-1.5 rounded-xl bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200"
              >
                Open Master Brain
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "outreach" && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-3 bg-surface border border-borderSubtle rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Tailored Pitch / Cover Letter</h3>
                <p className="text-xs text-zinc-400">
                  Crisp, non-robotic, grounded strictly in your Master Profile.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => regenerateSection("letter")}
                  disabled={regenerating === "letter"}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs text-indigo-300 flex items-center gap-1.5 transition-colors"
                >
                  <i className={regenerating === "letter" ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={() => copyValue("Cover letter", coverLetter)}
                  className="px-3 py-1.5 rounded-lg bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 flex items-center gap-1.5 transition-colors"
                >
                  <i className="ph ph-copy" /> Copy Pitch
                </button>
              </div>
            </div>
            <textarea
              value={coverLetter}
              onChange={(event) => setCoverLetter(event.target.value)}
              rows={11}
              placeholder="Paste or write the tailored pitch here. The MCP tailoring prompt can draft it from your verified profile."
              className="w-full bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl p-4 text-xs sm:text-sm text-zinc-200 leading-relaxed outline-none resize-none"
            />
          </div>

          <div className="lg:col-span-2 bg-surface border border-borderSubtle rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">3-Sentence Hiring Manager DM</h3>
                  <p className="text-xs text-zinc-400">High-signal LinkedIn / X outreach note.</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => regenerateSection("dm")}
                    disabled={regenerating === "dm"}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs text-indigo-300 flex items-center gap-1.5 transition-colors"
                  >
                    <i className={regenerating === "dm" ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
                    Regenerate
                  </button>
                  <button
                    type="button"
                    onClick={() => copyValue("LinkedIn DM", dm)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs text-indigo-300 flex items-center gap-1.5 transition-colors"
                  >
                    <i className="ph ph-copy" /> Copy DM
                  </button>
                </div>
              </div>
              <textarea
                value={dm}
                onChange={(event) => setDm(event.target.value)}
                rows={6}
                placeholder="Hi [Name] — I just applied for..."
                className="w-full bg-canvas border border-borderSubtle focus:border-indigo-500 rounded-xl p-3.5 text-xs sm:text-sm text-zinc-200 leading-relaxed outline-none resize-none"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-canvas border border-borderSubtle space-y-1.5">
              <div className="text-[11px] font-mono uppercase text-emerald-400">
                Outreach Checklist
              </div>
              <p className="text-xs text-zinc-400">1. Send application via ATS link.</p>
              <p className="text-xs text-zinc-400">
                2. DM Engineering Manager or Head of Product within 2 hours.
              </p>
              <p className="text-xs text-zinc-400">
                3. Link <span className="text-zinc-200 font-mono">{profile.site || "your portfolio"}</span>{" "}
                as proof of work.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === "followup" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-surface border border-borderSubtle rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md text-xs font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  DAY 5 TRIGGER
                </span>
                <span className="text-xs text-zinc-400">Due: {formatDate(due5)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => regenerateSection("followUp5")}
                  disabled={regenerating === "followUp5"}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs text-indigo-300 flex items-center gap-1"
                >
                  <i className={regenerating === "followUp5" ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={() => copyValue("Day-5 follow-up", followUp5)}
                  className="px-2.5 py-1 rounded-lg bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 flex items-center gap-1"
                >
                  <i className="ph ph-copy" /> Copy Email
                </button>
              </div>
            </div>
            <textarea
              value={followUp5}
              onChange={(event) => setFollowUp5(event.target.value)}
              rows={7}
              placeholder={`Subject: Quick follow-up: ${job.role} // ${profile.name}\n\nHi [Name], ...`}
              className="w-full bg-canvas border border-borderSubtle rounded-xl p-3.5 text-xs sm:text-sm text-zinc-200 leading-relaxed outline-none resize-none"
            />
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={day5Sent}
                  onChange={(event) => {
                    setDay5Sent(event.target.checked);
                    if (event.target.checked) showToast("Day-5 Follow-Up marked as sent!");
                  }}
                  className="rounded border-zinc-700 bg-canvas text-indigo-500 focus:ring-0"
                />
                Mark Day-5 Follow-Up Sent
              </label>
            </div>
          </div>

          <div className="bg-surface border border-borderSubtle rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md text-xs font-mono bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  DAY 12 FINAL BUMP
                </span>
                <span className="text-xs text-zinc-400">Due: {formatDate(due12)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => regenerateSection("followUp12")}
                  disabled={regenerating === "followUp12"}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/30 text-xs text-indigo-300 flex items-center gap-1"
                >
                  <i className={regenerating === "followUp12" ? "ph ph-circle-notch animate-spin" : "ph-bold ph-sparkle"} />
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={() => copyValue("Day-12 follow-up", followUp12)}
                  className="px-2.5 py-1 rounded-lg bg-elevated hover:bg-zinc-800 border border-borderSubtle text-xs text-zinc-200 flex items-center gap-1"
                >
                  <i className="ph ph-copy" /> Copy Email
                </button>
              </div>
            </div>
            <textarea
              value={followUp12}
              onChange={(event) => setFollowUp12(event.target.value)}
              rows={7}
              placeholder={`Subject: Closing the loop — ${job.role} @ ${job.company}\n\nHi [Name], ...`}
              className="w-full bg-canvas border border-borderSubtle rounded-xl p-3.5 text-xs sm:text-sm text-zinc-200 leading-relaxed outline-none resize-none"
            />
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={day12Sent}
                  onChange={(event) => {
                    setDay12Sent(event.target.checked);
                    if (event.target.checked) showToast("Day-12 Final Bump marked as sent!");
                  }}
                  className="rounded border-zinc-700 bg-canvas text-indigo-500 focus:ring-0"
                />
                Mark Day-12 Bump Sent
              </label>
            </div>
          </div>
        </div>
      )}

      {tab === "apply" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-surface border border-borderSubtle rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-white">Application submission</h3>
              <p className="text-xs text-zinc-400">
                Record when, where and how you submitted — pinned to the approved kit version.
              </p>
            </div>

            {job.appliedAt ? (
              <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs">
                Applied {formatDate(job.appliedAt)}
                {job.appliedKitVersion
                  ? ` · kit v${job.appliedKitVersion}`
                  : " · no approved kit linked"}
              </div>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs">
                Not marked Applied yet. Approve a kit, submit, then record it here.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] font-medium text-zinc-400">Method</span>
                <select
                  value={applicationMethod}
                  onChange={(event) => setApplicationMethod(event.target.value)}
                  className="w-full bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-zinc-200 outline-none focus:border-indigo-500 mt-1"
                >
                  <option value="">Choose…</option>
                  <option value="Company site">Company site (ATS)</option>
                  <option value="Email">Email</option>
                  <option value="LinkedIn">LinkedIn</option>
                  <option value="Referral">Referral</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-zinc-400">Application URL</span>
                <input
                  value={applicationUrl}
                  onChange={(event) => setApplicationUrl(event.target.value)}
                  placeholder="https://…"
                  className="w-full bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-zinc-200 outline-none focus:border-indigo-500 mt-1"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-medium text-zinc-400">
                  Submission reference / confirmation
                </span>
                <input
                  value={applicationReference}
                  onChange={(event) => setApplicationReference(event.target.value)}
                  placeholder="Confirmation id, recruiter email, referral name…"
                  className="w-full bg-canvas border border-borderSubtle rounded-xl px-3 py-2 text-xs text-zinc-200 outline-none focus:border-indigo-500 mt-1"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={saveApplication}
                disabled={applying}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-2"
              >
                <i className={applying ? "ph ph-circle-notch animate-spin" : "ph-bold ph-floppy-disk"} />
                {applying ? "Saving…" : "Save submission details"}
              </button>
              {job.status !== "Applied" && (
                <button
                  type="button"
                  onClick={() => changeStatus("Applied")}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-2"
                >
                  <i className="ph-bold ph-check" />
                  Mark Applied
                </button>
              )}
            </div>
          </div>

          <div className="bg-surface border border-borderSubtle rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">Approved kit required</h3>
            <p className="text-xs text-zinc-400">
              Marking this job Applied links the approved kit version so you always know exactly
              which CV was submitted.
            </p>
            {selectedKit ? (
              <div className="px-3 py-2 rounded-xl bg-canvas border border-borderSubtle text-xs text-zinc-300">
                Current selection:{" "}
                <span className="font-mono text-indigo-300">v{selectedKit.version}</span>{" "}
                <span
                  className={
                    selectedKit.status === "Approved" ? "text-emerald-300" : "text-amber-300"
                  }
                >
                  {selectedKit.status}
                </span>
              </div>
            ) : (
              <div className="px-3 py-2 rounded-xl bg-canvas border border-borderSubtle text-xs text-zinc-400">
                No kit generated yet. Use Tailor Kit first.
              </div>
            )}
            {selectedKit?.status !== "Approved" && (
              <button
                type="button"
                onClick={approveSelected}
                disabled={approving}
                className="w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-medium"
              >
                Approve v{selectedKit?.version} to apply
              </button>
            )}
            {job.appliedKitId && (
              <div className="text-[11px] font-mono text-zinc-500">
                Linked: kit #{job.appliedKitId} (v{job.appliedKitVersion})
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
