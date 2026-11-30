"use client";

import type { ProfileUI } from "@/lib/types";
import { copyText } from "@/components/careeros/utils";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  SectionLabel,
} from "./ui";

type ProfileViewProps = {
  profile: ProfileUI;
  onEdit: () => void;
  showToast: (message: string, tone?: "indigo" | "amber" | "green" | "red") => void;
};

function initials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "ME"
  );
}

export default function ProfileView({ profile, onEdit, showToast }: ProfileViewProps) {
  const hasExperience = profile.experienceBlocks.length > 0;

  async function copyCv() {
    if (!profile.baseCv) return;
    const ok = await copyText(profile.baseCv);
    showToast(ok ? "Base CV copied." : "Copy failed. Select the text manually.", ok ? "green" : "red");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Profile</h1>
          <p className="mt-1 text-sm text-zinc-500">
            The single source of truth. Kits may rephrase these facts, never invent new ones.
          </p>
        </div>
        <Button variant="primary" icon="ph ph-pencil-simple" onClick={onEdit}>
          Edit profile
        </Button>
      </div>

      <Card className="card-pad p-5">
        <div className="flex flex-wrap items-start gap-4">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-indigo-500/25 to-violet-500/10 text-lg font-semibold text-indigo-200">
            {initials(profile.name)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-white">
                {profile.name || "Your name"}
              </h2>
              <Badge tone="indigo">Master profile</Badge>
            </div>
            <p className="mt-1 text-sm text-zinc-400">{profile.headline || "Add a headline"}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-zinc-500">
              {profile.contact ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-canvas px-2.5 py-1">
                  <i className="ph ph-envelope-simple text-indigo-400" />
                  {profile.contact}
                </span>
              ) : null}
              {profile.site ? (
                <a
                  href={profile.site}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-canvas px-2.5 py-1 transition-colors hover:border-borderHover hover:text-zinc-300"
                >
                  <i className="ph ph-globe text-indigo-400" />
                  {profile.site}
                </a>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-canvas px-2.5 py-1">
                <i className="ph ph-buildings text-indigo-400" />
                {profile.workModePreference || "Remote"}
              </span>
              {profile.targetCompensation ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-canvas px-2.5 py-1">
                  <i className="ph ph-currency-dollar text-emerald-400" />
                  {profile.targetCompensation}
                </span>
              ) : null}
            </div>
          </div>
          <div className="hidden text-right sm:block">
            <p className="font-mono text-2xl font-semibold text-zinc-100">
              {profile.experienceBlocks.length}
            </p>
            <p className="text-[10px] uppercase tracking-wide text-zinc-600">experience blocks</p>
          </div>
        </div>

        {profile.summary ? (
          <p className="mt-5 border-t border-borderSubtle pt-4 text-sm leading-relaxed text-zinc-300">
            {profile.summary}
          </p>
        ) : (
          <p className="mt-5 border-t border-borderSubtle pt-4 text-xs text-zinc-500">
            Add a short summary so every tailored kit starts from your own words.
          </p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="card-pad lg:col-span-2">
          <CardHeader
            title="Experience blocks"
            subtitle="Reference by id. Every kit bullet must trace back to one of these facts."
            icon="ph ph-stack"
            className="px-0 pt-0"
          />
          {hasExperience ? (
            <div className="mt-5 space-y-5">
              {profile.experienceBlocks.map((block) => (
                <div key={block.id} className="relative border-l border-borderSubtle pl-4">
                  <span className="absolute -left-[4.5px] top-1.5 h-2 w-2 rounded-full border border-indigo-400/50 bg-indigo-500/60" />
                  <div className="flex flex-wrap items-baseline justify-between gap-1">
                    <p className="text-sm font-semibold text-zinc-100">{block.title}</p>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {block.period || [block.startDate, block.endDate ?? "Present"].filter(Boolean).join(" – ")}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500">{block.employer}</p>
                  {block.skills.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {block.skills.map((skill) => (
                        <Badge key={skill}>{skill}</Badge>
                      ))}
                    </div>
                  ) : null}
                  <ul className="mt-2 space-y-1.5">
                    {block.bullets.map((bullet, index) => (
                      <li key={`${block.id}-${index}`} className="flex gap-2 text-xs leading-relaxed text-zinc-400">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-600" />
                        <span>
                          {bullet}
                          <span className="ml-1.5 font-mono text-[9px] text-zinc-600">
                            #{index}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4">
              <EmptyState
                icon="ph ph-stack"
                title="No experience blocks yet"
                body="Add your roles and measurable bullets. Tailored kits can only rephrase facts that exist here."
              >
                <Button icon="ph ph-pencil-simple" onClick={onEdit}>
                  Edit profile
                </Button>
              </EmptyState>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="card-pad">
            <CardHeader title="Skills" icon="ph ph-lightning" className="px-0 pt-0" />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {profile.skills.length > 0 ? (
                profile.skills.map((skill) => {
                  const entry = profile.skillProfile.skills.find(
                    (item) => item.skill.toLowerCase() === skill.toLowerCase(),
                  );
                  return (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/20 bg-indigo-500/[0.07] px-2 py-1 text-[11px] text-indigo-200"
                    >
                      {skill}
                      {entry ? (
                        <span className="font-mono text-[9px] uppercase text-indigo-400/70">
                          {entry.level}
                        </span>
                      ) : null}
                    </span>
                  );
                })
              ) : (
                <p className="text-xs leading-relaxed text-zinc-500">
                  No skills yet. Tags from experience blocks also count toward fit.
                </p>
              )}
            </div>
          </Card>

          {(profile.skillProfile.adjacent.length > 0 || profile.skillProfile.growth.length > 0) && (
            <Card className="card-pad">
              <CardHeader
                title="Adjacent & growth"
                icon="ph ph-seedling"
                className="px-0 pt-0"
              />
              <div className="mt-3 space-y-2">
                {profile.skillProfile.adjacent.map((entry) => (
                  <div key={entry.skill} className="text-xs leading-relaxed text-zinc-400">
                    <span className="text-zinc-200 font-medium">{entry.skill}</span>
                    <span className="text-zinc-500"> ← </span>
                    <span className="text-indigo-300">{entry.related.join(", ")}</span>
                  </div>
                ))}
                {profile.skillProfile.growth.map((entry) => (
                  <div
                    key={`${entry.skill}-${entry.since}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-borderSubtle bg-canvas/50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-zinc-300">{entry.skill}</span>
                    <span className="font-mono text-[10px] uppercase text-emerald-300">
                      {entry.status}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card className="card-pad">
            <CardHeader
              title="Portfolio links"
              icon="ph ph-link"
              action={
                <button
                  type="button"
                  onClick={onEdit}
                  className="text-[10px] font-medium text-indigo-300 hover:text-indigo-200"
                >
                  Edit
                </button>
              }
              className="px-0 pt-0"
            />
            <div className="mt-3 space-y-2">
              {profile.portfolioLinks.length > 0 ? (
                profile.portfolioLinks.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="block rounded-lg border border-borderSubtle bg-canvas/50 px-3 py-2 transition-colors hover:border-borderHover"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-200">{link.title}</span>
                      <i className="ph ph-arrow-up-right text-xs text-zinc-500" />
                    </span>
                    {link.stack.length > 0 ? (
                      <span className="mt-1 block font-mono text-[10px] text-zinc-500">
                        {link.stack.join(" · ")}
                      </span>
                    ) : null}
                  </a>
                ))
              ) : (
                <p className="text-xs leading-relaxed text-zinc-500">
                  Add 2–3 projects that prove the work you want to be hired for.
                </p>
              )}
            </div>
          </Card>

          {profile.education ? (
            <Card className="card-pad">
              <SectionLabel>Education</SectionLabel>
              <p className="text-xs leading-relaxed text-zinc-300">{profile.education}</p>
            </Card>
          ) : null}
        </div>
      </div>

      <Card className="card-pad">
        <CardHeader
          title="Base CV"
          subtitle="Plain text. Never rendered as HTML. Kits are snapshots of this source."
          icon="ph ph-file-text"
          action={
            profile.baseCv ? (
              <Button size="sm" variant="ghost" icon="ph ph-copy" onClick={() => void copyCv()}>
                Copy
              </Button>
            ) : null
          }
          className="px-0 pt-0"
        />
        {profile.baseCv ? (
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-borderSubtle bg-canvas px-4 py-3 font-mono text-[11px] leading-relaxed text-zinc-400">
            {profile.baseCv}
          </pre>
        ) : (
          <p className="mt-3 rounded-xl border border-dashed border-borderSubtle bg-canvas/40 px-4 py-6 text-center text-xs text-zinc-500">
            Paste your base CV in the profile editor so every kit starts from a clean source.
          </p>
        )}
      </Card>
    </div>
  );
}
