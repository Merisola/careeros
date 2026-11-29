"use client";

import { useEffect, useState } from "react";
import type { JobUI, ProfileUI } from "@/lib/types";
import { updateJobDetails, updateJobStatus, saveKitEdits } from "@/app/actions";
import { JOB_STATUSES } from "@/lib/statuses";
import { CONTRACT_TYPES } from "@/lib/settings";
import { formatAddisDate } from "@/lib/dates";
import { copyText } from "@/components/careeros/utils";
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  StatusPill,
  Textarea,
  cn,
} from "./ui";

type DrawerTab = "overview" | "kit" | "jd";

type JobDrawerProps = {
  job: JobUI;
  profile: ProfileUI;
  onClose: () => void;
  onJobUpdated: (job: JobUI) => void;
  showToast: (message: string, tone?: "indigo" | "amber" | "green" | "red") => void;
};

function dateInput(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}

function extractionMeta(value: unknown): {
  strategy: string[];
  warnings: string[];
  titleSource: string;
  companySource: string;
} | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const strategy = Array.isArray(record.strategy)
    ? record.strategy.filter((item): item is string => typeof item === "string")
    : [];
  const warnings = Array.isArray(record.warnings)
    ? record.warnings.filter((item): item is string => typeof item === "string")
    : [];
  return {
    strategy,
    warnings,
    titleSource: typeof record.titleSource === "string" ? record.titleSource : "",
    companySource: typeof record.companySource === "string" ? record.companySource : "",
  };
}

export default function JobDrawer({
  job,
  profile,
  onClose,
  onJobUpdated,
  showToast,
}: JobDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("overview");
  const [statusBusy, setStatusBusy] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [savingKit, setSavingKit] = useState(false);
  const [error, setError] = useState("");

  const [contact, setContact] = useState(job.contact);
  const [notes, setNotes] = useState(job.notes);
  const [salary, setSalary] = useState(job.salary);
  const [workMode, setWorkMode] = useState(job.workMode);
  const [pay, setPay] = useState(job.payUsdMonth === null ? "" : String(job.payUsdMonth));
  const [tz, setTz] = useState(job.tzGapHours === null ? "" : String(job.tzGapHours));
  const [hires, setHires] = useState(
    job.hiresEthiopia === null ? "unknown" : job.hiresEthiopia ? "yes" : "no",
  );
  const [contract, setContract] = useState(job.contractType ?? "");
  const [deadline, setDeadline] = useState(dateInput(job.deadline));

  const [coverLetter, setCoverLetter] = useState(job.latestKit?.coverLetter ?? "");
  const [portfolioAngle, setPortfolioAngle] = useState(job.latestKit?.portfolioAngle ?? "");
  const [dm, setDm] = useState(job.latestKit?.dm ?? "");
  const [followUp5, setFollowUp5] = useState(job.latestKit?.followUp5 ?? "");
  const [followUp12, setFollowUp12] = useState(job.latestKit?.followUp12 ?? "");

  useEffect(() => {
    setContact(job.contact);
    setNotes(job.notes);
    setSalary(job.salary);
    setWorkMode(job.workMode);
    setPay(job.payUsdMonth === null ? "" : String(job.payUsdMonth));
    setTz(job.tzGapHours === null ? "" : String(job.tzGapHours));
    setHires(job.hiresEthiopia === null ? "unknown" : job.hiresEthiopia ? "yes" : "no");
    setContract(job.contractType ?? "");
    setDeadline(dateInput(job.deadline));
    setError("");
  }, [job.id]);

  useEffect(() => {
    setCoverLetter(job.latestKit?.coverLetter ?? "");
    setPortfolioAngle(job.latestKit?.portfolioAngle ?? "");
    setDm(job.latestKit?.dm ?? "");
    setFollowUp5(job.latestKit?.followUp5 ?? "");
    setFollowUp12(job.latestKit?.followUp12 ?? "");
  }, [job.id, job.latestKit?.id]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const extraction = extractionMeta(job.extraction);
  const kit = job.latestKit?.cv ?? job.draftCv;
  const readOnly = job.isDemo;

  async function changeStatus(status: string) {
    if (readOnly) return;
    setStatusBusy(true);
    setError("");
    try {
      const result = await updateJobStatus(job.id, status);
      if (!result.ok) {
        setError(result.error);
        showToast(result.error, "red");
        return;
      }
      onJobUpdated(result.data);
      showToast(`Moved to ${status}.`, status === "Applied" ? "green" : "indigo");
    } finally {
      setStatusBusy(false);
    }
  }

  async function saveDetails() {
    if (readOnly) return;
    setError("");
    const payValue = pay.trim() === "" ? null : Number(pay);
    const tzValue = tz.trim() === "" ? null : Number(tz);
    if (payValue !== null && (!Number.isInteger(payValue) || payValue < 0)) {
      setError("Monthly pay must be a whole number or blank.");
      return;
    }
    if (tzValue !== null && (!Number.isInteger(tzValue) || tzValue < 0)) {
      setError("Timezone gap must be a whole number or blank.");
      return;
    }

    setSavingDetails(true);
    try {
      const result = await updateJobDetails(job.id, {
        contact,
        notes,
        salary,
        workMode,
        payUsdMonth: payValue,
        tzGapHours: tzValue,
        hiresEthiopia: hires === "unknown" ? null : hires === "yes",
        contractType: contract || null,
        deadline: deadline || null,
      });
      if (!result.ok) {
        setError(result.error);
        showToast(result.error, "red");
        return;
      }
      onJobUpdated(result.data);
      showToast("Job details saved.", "green");
    } finally {
      setSavingDetails(false);
    }
  }

  async function markReviewed() {
    if (readOnly) return;
    const result = await updateJobDetails(job.id, { needsReview: false });
    if (!result.ok) {
      showToast(result.error, "red");
      return;
    }
    onJobUpdated(result.data);
    showToast("Marked as reviewed.", "green");
  }

  async function saveKit() {
    if (readOnly) return;
    setError("");
    setSavingKit(true);
    try {
      const result = await saveKitEdits(job.id, {
        coverLetter,
        portfolioAngle,
        dm,
        followUp5,
        followUp12,
      });
      if (!result.ok) {
        setError(result.error);
        showToast(result.error, "red");
        return;
      }
      onJobUpdated(result.data);
      showToast(
        `Kit v${result.data.latestKit?.version ?? "?"} saved. Every save creates a new version.`,
        "green",
      );
    } finally {
      setSavingKit(false);
    }
  }

  async function copy(value: string, label: string) {
    const ok = await copyText(value);
    showToast(ok ? `${label} copied.` : "Copy failed. Select it manually.", ok ? "green" : "red");
  }

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close job details"
        className="overlay-fade absolute inset-0 bg-black/70"
        onClick={onClose}
      />
      <aside className="drawer-panel absolute right-0 top-0 flex h-full w-full max-w-2xl flex-col border-l border-borderSubtle bg-canvas shadow-2xl">
        <div className="border-b border-borderSubtle px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill status={job.status} />
                {job.isDemo ? <Badge tone="amber">Sample · read only</Badge> : null}
                {job.needsReview ? <Badge tone="amber">Needs review</Badge> : null}
                {job.blocked ? <Badge tone="red">Dealbreaker</Badge> : null}
              </div>
              <h2 className="mt-2 truncate text-lg font-semibold tracking-tight text-white">
                {job.role}
              </h2>
              <p className="truncate text-sm text-zinc-400">
                {job.company}
                {job.workMode ? ` · ${job.workMode}` : ""}
                {job.source ? ` · ${job.source}` : ""}
              </p>
            </div>
            <Button variant="ghost" size="sm" icon="ph ph-x" onClick={onClose} aria-label="Close">
              Close
            </Button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Select
              aria-label="Job status"
              value={job.status}
              disabled={statusBusy || readOnly}
              onChange={(event) => void changeStatus(event.target.value)}
              className="w-36 py-1.5 text-xs"
            >
              {JOB_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </Select>
            {job.url ? (
              <a
                href={job.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-elevated px-2.5 py-1.5 text-xs text-zinc-300 transition-colors hover:border-borderHover hover:text-white"
              >
                <i className="ph ph-arrow-up-right text-xs" />
                Original
              </a>
            ) : null}
            {job.fitScore !== null ? <Badge tone="indigo">Fit {job.fitScore.toFixed(1)}</Badge> : null}
            {job.deadline ? (
              <Badge tone="amber">
                Deadline {formatAddisDate(new Date(job.deadline), { month: "short", day: "numeric" })}
              </Badge>
            ) : null}
            {job.payUsdMonth !== null ? (
              <Badge tone="green">${job.payUsdMonth.toLocaleString("en-US")}/mo</Badge>
            ) : null}
          </div>
        </div>

        <div className="flex border-b border-borderSubtle px-3">
          {(
            [
              ["overview", "Overview", "ph ph-identification-card"],
              ["kit", `Kit${job.latestKit ? ` v${job.latestKit.version}` : ""}`, "ph ph-magic-wand"],
              ["jd", "Job description", "ph ph-file-text"],
            ] as Array<[DrawerTab, string, string]>
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors",
                tab === id
                  ? "border-indigo-500 text-white"
                  : "border-transparent text-zinc-500 hover:text-zinc-300",
              )}
            >
              <i className={icon} />
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {job.isDemo ? (
            <div className="mb-4 rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-200/85">
              <i className="ph ph-flask mr-1 text-amber-400" />
              This is sample data for the tour. Editing is disabled, and it never counts toward your real
              pipeline.
            </div>
          ) : null}

          {tab === "overview" ? (
            <div className="space-y-5">
              {job.blocked && job.dealbreakers.length > 0 ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.07] px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-200">
                    <i className="ph ph-x-circle text-sm" />
                    Explicit dealbreaker
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {job.dealbreakers.map((item) => (
                      <li key={item} className="text-xs leading-relaxed text-rose-200/80">
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {job.unknowns.length > 0 ? (
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.05] px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                    <i className="ph ph-question text-sm" />
                    Unknown, not blocking
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {job.unknowns.map((item) => (
                      <li key={item} className="text-xs leading-relaxed text-amber-200/70">
                        • {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {job.needsReview ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5">
                  <i className="ph ph-warning text-sm text-amber-400" />
                  <p className="text-xs text-amber-200/85">
                    Extraction needed the fallback. Check the title, company, and description.
                  </p>
                  {!readOnly ? (
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void markReviewed()}>
                      Mark reviewed
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">Summary</p>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">{job.jdSummary}</p>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-borderSubtle bg-surface px-3.5 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Matched skills
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {job.matchedSkills.length > 0 ? (
                      job.matchedSkills.map((skill) => (
                        <Badge key={skill} tone="green">
                          {skill}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-zinc-600">None detected yet</span>
                    )}
                  </div>
                </div>
                <div className="rounded-xl border border-borderSubtle bg-surface px-3.5 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Gaps to address
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {job.missingSkills.length > 0 ? (
                      job.missingSkills.map((skill) => (
                        <Badge key={skill} tone="amber">
                          {skill}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-zinc-600">No gaps detected</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-borderSubtle bg-surface p-4">
                <p className="text-sm font-semibold text-zinc-100">Details</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Blank dealbreaker fields stay unknown. Unknown never blocks a job.
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="Contact">
                    <Input
                      value={contact}
                      onChange={(event) => setContact(event.target.value)}
                      disabled={readOnly}
                      placeholder="Recruiter or referral"
                    />
                  </Field>
                  <Field label="Salary text">
                    <Input
                      value={salary}
                      onChange={(event) => setSalary(event.target.value)}
                      disabled={readOnly}
                      placeholder="$6,500 / month"
                    />
                  </Field>
                  <Field label="Work mode">
                    <Select
                      value={workMode}
                      onChange={(event) => setWorkMode(event.target.value)}
                      disabled={readOnly}
                    >
                      <option value="Remote">Remote</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="On-Site">On-Site</option>
                      <option value="Remote (Preferred)">Remote (Preferred)</option>
                    </Select>
                  </Field>
                  <Field label="Monthly pay (USD)" hint="blank = unknown">
                    <Input
                      type="number"
                      min={0}
                      value={pay}
                      onChange={(event) => setPay(event.target.value)}
                      disabled={readOnly}
                      placeholder="Unknown"
                    />
                  </Field>
                  <Field label="Timezone gap (hours)" hint="blank = unknown">
                    <Input
                      type="number"
                      min={0}
                      max={12}
                      value={tz}
                      onChange={(event) => setTz(event.target.value)}
                      disabled={readOnly}
                      placeholder="Unknown"
                    />
                  </Field>
                  <Field label="Hires in Ethiopia" hint="three-state">
                    <Select
                      value={hires}
                      onChange={(event) => setHires(event.target.value)}
                      disabled={readOnly}
                    >
                      <option value="unknown">Unknown</option>
                      <option value="yes">Yes, explicitly</option>
                      <option value="no">No, explicitly excluded</option>
                    </Select>
                  </Field>
                  <Field label="Contract type" hint="blank = unknown">
                    <Select
                      value={contract}
                      onChange={(event) => setContract(event.target.value)}
                      disabled={readOnly}
                    >
                      <option value="">Unknown</option>
                      {CONTRACT_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Deadline" hint="Addis calendar">
                    <Input
                      type="date"
                      value={deadline}
                      onChange={(event) => setDeadline(event.target.value)}
                      disabled={readOnly}
                    />
                  </Field>
                </div>
                <Field className="mt-3" label="Notes">
                  <Textarea
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    disabled={readOnly}
                    className="min-h-20"
                    placeholder="Referrals, interview prep, follow-up context…"
                  />
                </Field>
                {error ? (
                  <p className="mt-3 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {error}
                  </p>
                ) : null}
                {!readOnly ? (
                  <div className="mt-3 flex justify-end">
                    <Button
                      variant="primary"
                      icon="ph ph-check"
                      onClick={() => void saveDetails()}
                      disabled={savingDetails}
                    >
                      {savingDetails ? "Saving…" : "Save details"}
                    </Button>
                  </div>
                ) : null}
              </div>

              {extraction ? (
                <div className="rounded-xl border border-borderSubtle bg-canvas/50 px-3.5 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Extraction trail
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {extraction.strategy.length > 0 ? extraction.strategy.join(" → ") : "manual"}
                    {extraction.titleSource ? ` · title: ${extraction.titleSource}` : ""}
                    {extraction.companySource ? ` · company: ${extraction.companySource}` : ""}
                  </p>
                  {extraction.warnings.length > 0 ? (
                    <ul className="mt-1.5 space-y-1">
                      {extraction.warnings.map((warning) => (
                        <li key={warning} className="text-[10px] leading-relaxed text-zinc-600">
                          • {warning}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "kit" ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borderSubtle bg-surface px-3.5 py-3">
                <div>
                  <p className="text-xs font-semibold text-zinc-200">
                    {job.latestKit ? `Latest kit: v${job.latestKit.version}` : "No saved kit yet"}
                  </p>
                  <p className="mt-0.5 text-[10px] text-zinc-500">
                    Every save creates a new immutable version. Only the first save moves Saved → Tailored.
                  </p>
                </div>
                <Badge tone={job.latestKit ? "green" : "neutral"}>
                  {job.latestKit ? "Saved" : "Draft"}
                </Badge>
              </div>

              <div className="rounded-xl border border-borderSubtle bg-surface p-4">
                <p className="text-sm font-semibold text-zinc-100">CV snapshot</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  Fact-locked to your master profile. Rephrase, never invent.
                </p>
                <div className="mt-3 space-y-3">
                  {kit.blocks.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      Add experience blocks to your profile first.
                    </p>
                  ) : (
                    kit.blocks.map((block) => {
                      const source = profile.experienceBlocks.find((item) => item.id === block.blockId);
                      return (
                        <div key={block.blockId} className="border-l border-borderSubtle pl-3">
                          <p className="text-xs font-medium text-zinc-200">
                            {source ? `${source.title} · ${source.employer}` : block.blockId}
                          </p>
                          <ul className="mt-1 space-y-1">
                            {block.bullets.map((bullet, index) => (
                              <li key={`${block.blockId}-${index}`} className="text-[11px] leading-relaxed text-zinc-400">
                                • {bullet.text}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {(
                [
                  ["Cover letter", coverLetter, setCoverLetter],
                  ["Portfolio angle", portfolioAngle, setPortfolioAngle],
                  ["LinkedIn DM", dm, setDm],
                  ["Day-5 follow-up", followUp5, setFollowUp5],
                  ["Day-12 follow-up", followUp12, setFollowUp12],
                ] as Array<[string, string, (value: string) => void]>
              ).map(([label, value, setter]) => (
                <Field key={label} label={label}>
                  <Textarea
                    value={value}
                    onChange={(event) => setter(event.target.value)}
                    disabled={readOnly}
                    className={label.includes("DM") || label.includes("follow-up") ? "min-h-20" : "min-h-32"}
                    placeholder={`Write the ${label.toLowerCase()}…`}
                  />
                </Field>
              ))}

              {error ? (
                <p className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {error}
                </p>
              ) : null}

              {!readOnly ? (
                <div className="flex items-center justify-between gap-2 border-t border-borderSubtle pt-4">
                  <p className="text-[10px] text-zinc-600">
                    Saving does not overwrite earlier versions.
                  </p>
                  <Button variant="primary" icon="ph ph-floppy-disk" onClick={() => void saveKit()} disabled={savingKit}>
                    {savingKit ? "Saving…" : "Save kit"}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "jd" ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                  Plain text · {job.jdText.length.toLocaleString("en-US")} characters
                </p>
                <Button size="sm" variant="ghost" icon="ph ph-copy" onClick={() => void copy(job.jdText, "Job description")}>
                  Copy
                </Button>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-borderSubtle bg-surface px-4 py-3 font-sans text-xs leading-relaxed text-zinc-300">
                {job.jdText}
              </pre>
            </div>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
