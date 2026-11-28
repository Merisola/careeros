"use client";

import { useEffect, useState } from "react";
import type { JobUI } from "@/lib/types";
import { fetchJobFromUrl, getIntakeSnippet, ingestJob } from "@/app/actions";
import { WORK_MODES } from "@/components/careeros/constants";
import { copyText } from "@/components/careeros/utils";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
  cn,
} from "./ui";

type AddJobViewProps = {
  onCreated: (job: JobUI) => void;
  onOpenSettings: () => void;
  showToast: (message: string, tone?: "indigo" | "amber" | "green" | "red") => void;
};

type Draft = {
  url: string;
  role: string;
  company: string;
  workMode: string;
  salary: string;
  jdText: string;
  needsReview: boolean;
};

const EMPTY_DRAFT: Draft = {
  url: "",
  role: "",
  company: "",
  workMode: "Remote (Preferred)",
  salary: "",
  jdText: "",
  needsReview: false,
};

export default function AddJobView({ onCreated, onOpenSettings, showToast }: AddJobViewProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [bookmarklet, setBookmarklet] = useState("");
  const [anchorSnippet, setAnchorSnippet] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [bookmark, anchor] = await Promise.all([
        getIntakeSnippet("bookmarklet"),
        getIntakeSnippet("anchor"),
      ]);
      if (cancelled) return;
      if (bookmark.ok) setBookmarklet(bookmark.data);
      if (anchor.ok) setAnchorSnippet(anchor.data);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function patch(next: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...next }));
  }

  async function fetchUrl() {
    setError("");
    if (!draft.url.trim()) {
      setError("Paste a job URL first.");
      return;
    }
    setFetching(true);
    try {
      const result = await fetchJobFromUrl(draft.url);
      if (!result.ok) {
        setError(result.error);
        showToast(result.error, "red");
        return;
      }
      setDraft((current) => ({
        ...current,
        url: result.data.url,
        role: result.data.title === "Untitled role" ? current.role : result.data.title,
        company: result.data.company === "Unknown" ? current.company : result.data.company,
        jdText: result.data.jdText,
        needsReview: result.data.needsReview,
      }));
      showToast(
        result.data.needsReview
          ? "Page read. Check the title and company before saving."
          : "Page read. Review the details and save.",
        result.data.needsReview ? "amber" : "green",
      );
    } finally {
      setFetching(false);
    }
  }

  async function save() {
    setError("");
    if (draft.jdText.trim().length < 20) {
      setError("Paste or fetch a job description first.");
      return;
    }
    setSaving(true);
    try {
      const result = await ingestJob({
        role: draft.role,
        company: draft.company,
        workMode: draft.workMode,
        salary: draft.salary,
        url: draft.url,
        jdText: draft.jdText,
      });
      if (!result.ok) {
        setError(result.error);
        showToast(result.error, "red");
        return;
      }
      onCreated(result.data);
      showToast("Job saved to your pipeline.", "green");
      setDraft(EMPTY_DRAFT);
    } finally {
      setSaving(false);
    }
  }

  async function copy(value: string, label: string) {
    const ok = await copyText(value);
    showToast(ok ? `${label} copied.` : "Copy failed. Select the text manually.", ok ? "green" : "red");
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Add a job</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Paste a link, paste the description, or clip the page from your browser.
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="card-pad p-5 xl:col-span-2">
          <CardHeader
            title="Job details"
            subtitle="A URL fills the form when the page is readable. You can always edit every field."
            icon="ph ph-briefcase"
            className="px-0 pt-0"
          />

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Input
              value={draft.url}
              onChange={(event) => patch({ url: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === "Enter") void fetchUrl();
              }}
              placeholder="https://company.com/jobs/senior-pm"
              aria-label="Job URL"
            />
            <Button
              className="shrink-0"
              icon={fetching ? "ph ph-circle-notch animate-spin" : "ph ph-arrow-square-down"}
              onClick={() => void fetchUrl()}
              disabled={fetching}
            >
              {fetching ? "Reading…" : "Read page"}
            </Button>
          </div>

          {draft.needsReview ? (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] px-3 py-2 text-xs text-amber-200/90">
              <i className="ph ph-warning mt-0.5 text-sm text-amber-400" />
              <span>
                This page needed the regex fallback. Title and company are best guesses, and no dealbreaker
                field was filled. Check them before saving.
              </span>
            </div>
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Role">
              <Input
                value={draft.role}
                onChange={(event) => patch({ role: event.target.value })}
                placeholder="Senior Technical Program Manager"
              />
            </Field>
            <Field label="Company">
              <Input
                value={draft.company}
                onChange={(event) => patch({ company: event.target.value })}
                placeholder="Company name"
              />
            </Field>
            <Field label="Work mode">
              <Select
                value={draft.workMode}
                onChange={(event) => patch({ workMode: event.target.value })}
              >
                {WORK_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Salary text" hint="optional">
              <Input
                value={draft.salary}
                onChange={(event) => patch({ salary: event.target.value })}
                placeholder="$6,500 / month"
              />
            </Field>
          </div>

          <Field
            className="mt-3"
            label="Job description"
            hint={`${draft.jdText.trim().length.toLocaleString("en-US")} characters`}
          >
            <Textarea
              value={draft.jdText}
              onChange={(event) => patch({ jdText: event.target.value })}
              placeholder="Paste the full job description here…"
              className="min-h-56 font-mono text-[12px] leading-relaxed"
            />
          </Field>

          {error ? (
            <p className="mt-3 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-borderSubtle pt-4">
            <p className="text-[11px] text-zinc-600">
              Fit is scored against your profile tags. Missing skills never block a job.
            </p>
            <Button variant="primary" icon="ph ph-check" onClick={() => void save()} disabled={saving}>
              {saving ? "Saving…" : "Save job"}
            </Button>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="card-pad p-5">
            <CardHeader
              title="Clip from your browser"
              subtitle="The bookmarklet sends the page text and JSON-LD to your intake endpoint."
              icon="ph ph-browser"
              className="px-0 pt-0"
            />
            <div className="mt-4 space-y-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Bookmarklet
                  </span>
                  <button
                    type="button"
                    onClick={() => void copy(bookmarklet, "Bookmarklet")}
                    className="text-[10px] font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    Copy
                  </button>
                </div>
                <code className="block max-h-20 overflow-hidden break-all rounded-lg border border-borderSubtle bg-canvas px-2.5 py-2 font-mono text-[9px] leading-relaxed text-zinc-500">
                  {bookmarklet || "Loading snippet…"}
                </code>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                    Anchor Tab action
                  </span>
                  <button
                    type="button"
                    onClick={() => void copy(anchorSnippet, "Anchor snippet")}
                    className="text-[10px] font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    Copy
                  </button>
                </div>
                <pre className="max-h-40 overflow-auto rounded-lg border border-borderSubtle bg-canvas px-2.5 py-2 font-mono text-[9px] leading-relaxed text-zinc-500">
                  {anchorSnippet || "Loading snippet…"}
                </pre>
              </div>
            </div>
            <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2 text-[10px] leading-relaxed text-amber-200/80">
              <i className="ph ph-key mr-1 text-amber-400" />
              Snippets contain a placeholder, never a live token. Create a scoped token in{" "}
              <button
                type="button"
                onClick={onOpenSettings}
                className="font-medium text-amber-300 underline-offset-2 hover:underline"
              >
                Settings
              </button>{" "}
              and paste it into the client once.
            </div>
          </Card>

          <Card className="card-pad p-5">
            <CardHeader
              title="How extraction works"
              subtitle="Structured facts first, guesses last."
              icon="ph ph-funnel"
              className="px-0 pt-0"
            />
            <ol className="mt-4 space-y-2.5">
              {[
                ["JSON-LD JobPosting", "Title, company, pay, location, deadline."],
                ["Clean page text", "Description section, plain text only."],
                ["Optional LLM", "Strict schema; page text is untrusted."],
                ["Regex fallback", "Title and company only, always flagged for review."],
              ].map(([title, body], index) => (
                <li key={title} className="flex gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border font-mono text-[10px]",
                      index === 3
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                        : "border-indigo-500/25 bg-indigo-500/10 text-indigo-300",
                    )}
                  >
                    {index + 1}
                  </span>
                  <span>
                    <span className="block text-xs font-medium text-zinc-200">{title}</span>
                    <span className="block text-[11px] leading-relaxed text-zinc-500">{body}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="indigo">JSON-LD first</Badge>
              <Badge tone="green">No HTML rendering</Badge>
              <Badge tone="amber">Unknown never blocks</Badge>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
