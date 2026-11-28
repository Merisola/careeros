"use client";

import { useEffect, useState } from "react";
import type { ProfileUI } from "@/lib/types";
import { saveProfile } from "@/app/actions";
import { WORK_MODES } from "@/components/careeros/constants";
import { Button, Field, Input, Select, Textarea } from "./ui";

type ProfileDrawerProps = {
  profile: ProfileUI;
  onClose: () => void;
  onSaved: (profile: ProfileUI) => void;
  showToast: (message: string, tone?: "indigo" | "amber" | "green" | "red") => void;
};

export default function ProfileDrawer({ profile, onClose, onSaved, showToast }: ProfileDrawerProps) {
  const [name, setName] = useState(profile.name);
  const [headline, setHeadline] = useState(profile.headline);
  const [contact, setContact] = useState(profile.contact);
  const [site, setSite] = useState(profile.site);
  const [workMode, setWorkMode] = useState(profile.workModePreference);
  const [targetCompensation, setTargetCompensation] = useState(profile.targetCompensation);
  const [summary, setSummary] = useState(profile.summary);
  const [education, setEducation] = useState(profile.education);
  const [skills, setSkills] = useState(profile.skills.join(", "));
  const [cvFormat, setCvFormat] = useState(profile.cvFormat);
  const [baseCv, setBaseCv] = useState(profile.baseCv);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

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

  async function save() {
    setError("");
    setSaving(true);
    try {
      const result = await saveProfile({
        name,
        headline,
        contact,
        site,
        summary,
        education,
        workModePreference: workMode,
        targetCompensation,
        baseCv,
        cvFormat,
        skills: skills
          .split(",")
          .map((skill) => skill.trim())
          .filter(Boolean),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSaved(result.data);
      showToast("Profile saved. New kits will use these facts.", "green");
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close profile editor"
        className="overlay-fade absolute inset-0 bg-black/70"
        onClick={onClose}
      />
      <aside className="drawer-panel absolute right-0 top-0 flex h-full w-full max-w-2xl flex-col border-l border-borderSubtle bg-canvas shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-borderSubtle px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-white">Edit profile</p>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Facts only. Tailored kits may rephrase, never invent.
            </p>
          </div>
          <Button variant="ghost" size="sm" icon="ph ph-x" onClick={onClose} aria-label="Close">
            Close
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name">
              <Input value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Headline">
              <Input
                value={headline}
                onChange={(event) => setHeadline(event.target.value)}
                placeholder="Technical Project Manager"
              />
            </Field>
            <Field label="Contact">
              <Input
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                placeholder="email or phone"
              />
            </Field>
            <Field label="Website">
              <Input
                value={site}
                onChange={(event) => setSite(event.target.value)}
                placeholder="https://…"
              />
            </Field>
            <Field label="Work mode">
              <Select value={workMode} onChange={(event) => setWorkMode(event.target.value)}>
                {WORK_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Target compensation">
              <Input
                value={targetCompensation}
                onChange={(event) => setTargetCompensation(event.target.value)}
                placeholder="$5,000 / month"
              />
            </Field>
          </div>

          <Field className="mt-4" label="Summary">
            <Textarea
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              className="min-h-28"
              placeholder="Two or three sentences on the work you do best."
            />
          </Field>

          <Field className="mt-4" label="Education">
            <Textarea
              value={education}
              onChange={(event) => setEducation(event.target.value)}
              className="min-h-20"
              placeholder="Degree, institution, year"
            />
          </Field>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Skills" hint="comma separated">
              <Input
                value={skills}
                onChange={(event) => setSkills(event.target.value)}
                placeholder="SQL, roadmaps, APIs"
              />
            </Field>
            <Field label="CV format" hint="optional">
              <Input
                value={cvFormat}
                onChange={(event) => setCvFormat(event.target.value)}
                placeholder="One page, ATS-safe"
              />
            </Field>
          </div>

          <Field className="mt-4" label="Base CV" hint="plain text">
            <Textarea
              value={baseCv}
              onChange={(event) => setBaseCv(event.target.value)}
              className="min-h-56 font-mono text-[11px]"
              placeholder="Paste your base CV here…"
            />
          </Field>

          <div className="mt-4 rounded-xl border border-borderSubtle bg-surface px-3.5 py-3">
            <p className="text-[11px] font-medium text-zinc-300">Experience blocks are protected</p>
            <p className="mt-1 text-[10px] leading-relaxed text-zinc-500">
              This editor updates identity, summary, skills and the base CV. Use the profile JSON import or
              MCP tools to add structured experience blocks; kits are fact-locked to those blocks.
            </p>
          </div>

          {error ? (
            <p className="mt-4 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-borderSubtle bg-surface/60 px-5 py-3.5">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon="ph ph-check" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save profile"}
          </Button>
        </div>
      </aside>
    </div>
  );
}
