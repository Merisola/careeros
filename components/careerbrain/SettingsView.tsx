"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  ApiTokenUI,
  AppearanceSettings,
  JobUI,
  McpToolMeta,
  ProfileUI,
} from "@/lib/types";
import {
  clearSampleData,
  createApiToken,
  loadSampleData,
  revokeApiToken,
  saveHuntSettings,
} from "@/app/actions";
import { copyText } from "@/components/careeros/utils";
import { CONTRACT_TYPES } from "@/lib/settings";
import { formatAddisDate } from "@/lib/dates";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Toggle,
  cn,
} from "./ui";

const TOKEN_SCOPES = ["intake:write", "jobs:read", "jobs:write", "mcp"] as const;
const DEFAULT_SCOPES = ["intake:write", "jobs:read", "mcp"] as const;

type SettingsViewProps = {
  profile: ProfileUI;
  tokens: ApiTokenUI[];
  demoCount: number;
  mcpTools: McpToolMeta[];
  appearance: AppearanceSettings;
  onAppearanceChange: (next: AppearanceSettings) => void;
  onProfileUpdated: (profile: ProfileUI) => void;
  onTokensChange: (tokens: ApiTokenUI[]) => void;
  onSampleLoaded: (jobs: JobUI[]) => void;
  onDemoCleared: () => void;
  showToast: (message: string, tone?: "indigo" | "amber" | "green" | "red") => void;
};

export default function SettingsView({
  profile,
  tokens,
  demoCount,
  mcpTools,
  appearance,
  onAppearanceChange,
  onProfileUpdated,
  onTokensChange,
  onSampleLoaded,
  onDemoCleared,
  showToast,
}: SettingsViewProps) {
  const rules = profile.settings.dealbreakers;

  const [weeklyGoal, setWeeklyGoal] = useState(String(profile.settings.weeklyGoal));
  const [enforceLocation, setEnforceLocation] = useState(rules.enforceLocationEligibility);
  const [minPay, setMinPay] = useState(rules.minPayUsdMonth === null ? "" : String(rules.minPayUsdMonth));
  const [maxTz, setMaxTz] = useState(rules.maxTzGapHours === null ? "" : String(rules.maxTzGapHours));
  const [contracts, setContracts] = useState<string[]>(rules.contractTypes);
  const [savingRules, setSavingRules] = useState(false);

  const [tokenName, setTokenName] = useState("Bookmarklet");
  const [tokenScopes, setTokenScopes] = useState<string[]>([...DEFAULT_SCOPES]);
  const [creatingToken, setCreatingToken] = useState(false);
  const [rawToken, setRawToken] = useState("");
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const [sampleBusy, setSampleBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const activeTokens = useMemo(() => tokens.filter((token) => !token.revokedAt), [tokens]);

  function toggleContract(type: string) {
    setContracts((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    );
  }

  async function saveRules() {
    const goal = Number(weeklyGoal);
    if (!Number.isFinite(goal) || goal < 1 || goal > 100) {
      showToast("Weekly goal must be between 1 and 100.", "red");
      return;
    }
    const pay = minPay.trim() === "" ? null : Number(minPay);
    const tz = maxTz.trim() === "" ? null : Number(maxTz);
    if (pay !== null && (!Number.isFinite(pay) || pay < 0)) {
      showToast("Minimum pay must be a positive number or blank.", "red");
      return;
    }
    if (tz !== null && (!Number.isFinite(tz) || tz < 0 || tz > 12)) {
      showToast("Timezone gap must be between 0 and 12 hours or blank.", "red");
      return;
    }

    setSavingRules(true);
    try {
      const result = await saveHuntSettings({
        weeklyGoal: goal,
        dealbreakers: {
          enforceLocationEligibility: enforceLocation,
          minPayUsdMonth: pay,
          maxTzGapHours: tz,
          contractTypes: contracts,
        },
      });
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      onProfileUpdated(result.data);
      showToast("Hunt settings saved.", "green");
    } finally {
      setSavingRules(false);
    }
  }

  async function createToken() {
    setCreatingToken(true);
    try {
      const result = await createApiToken({ name: tokenName, scopes: tokenScopes });
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      setRawToken(result.data.token);
      onTokensChange([result.data.record, ...tokens]);
      showToast("Token created. Copy it now; it will not be shown again.", "amber");
    } finally {
      setCreatingToken(false);
    }
  }

  async function revokeToken(token: ApiTokenUI) {
    if (!window.confirm(`Revoke "${token.name}"? Clients using it will get 401 immediately.`)) return;
    setRevokingId(token.id);
    try {
      const result = await revokeApiToken(token.id);
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      onTokensChange(tokens.map((item) => (item.id === result.data.id ? result.data : item)));
      showToast("Token revoked.", "amber");
    } finally {
      setRevokingId(null);
    }
  }

  async function loadSamples() {
    setSampleBusy(true);
    try {
      const result = await loadSampleData();
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      onSampleLoaded(result.data);
      showToast(
        result.data.length > 0 ? `Sample data ready (${result.data.length} jobs).` : "Sample data ready.",
        "amber",
      );
    } finally {
      setSampleBusy(false);
    }
  }

  async function clearSamples() {
    if (!window.confirm("Delete all sample jobs? Real jobs are not touched.")) return;
    setSampleBusy(true);
    try {
      const result = await clearSampleData();
      if (!result.ok) {
        showToast(result.error, "red");
        return;
      }
      onDemoCleared();
      showToast(`Removed ${result.data.removed} sample job(s).`, "green");
    } finally {
      setSampleBusy(false);
    }
  }

  async function copy(value: string, label: string) {
    const ok = await copyText(value);
    showToast(ok ? `${label} copied.` : "Copy failed. Select it manually.", ok ? "green" : "red");
  }

  const intakeExample = `curl -X POST "${origin || "https://your-app"}/api/jobs/intake" \\
  -H "Authorization: Bearer __PASTE_TOKEN__" \\
  -H "Content-Type: application/json" \\
  -d '{"url":"https://example.com/jobs/1","title":"Role","innerText":"..."}'`;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Settings</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Hunt rules live in your profile. Appearance and plan checkboxes stay on this device.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="card-pad p-5 lg:col-span-2">
          <CardHeader
            title="Hunt settings"
            subtitle="Only explicit job facts can trigger a dealbreaker. Unknown values are listed, never blocked."
            icon="ph ph-shield-check"
            className="px-0 pt-0"
          />
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Field label="Weekly goal">
              <Input
                type="number"
                min={1}
                max={100}
                value={weeklyGoal}
                onChange={(event) => setWeeklyGoal(event.target.value)}
              />
            </Field>
            <Field label="Minimum pay" hint="USD / month">
              <Input
                type="number"
                min={0}
                value={minPay}
                onChange={(event) => setMinPay(event.target.value)}
                placeholder="No minimum"
              />
            </Field>
            <Field label="Max timezone gap" hint="hours">
              <Input
                type="number"
                min={0}
                max={12}
                value={maxTz}
                onChange={(event) => setMaxTz(event.target.value)}
                placeholder="No limit"
              />
            </Field>
          </div>

          <div className="mt-4">
            <Toggle
              checked={enforceLocation}
              onChange={setEnforceLocation}
              label="Enforce location eligibility"
              description="Roles locked to another country/region are blocked unless relocation is offered. Unknowns are shown, never blocked."
            />
          </div>

          <div className="mt-4">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
              Preferred contract types
            </p>
            <div className="flex flex-wrap gap-1.5">
              {CONTRACT_TYPES.map((type) => {
                const active = contracts.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => toggleContract(type)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                      active
                        ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                        : "border-borderSubtle bg-canvas text-zinc-400 hover:border-borderHover",
                    )}
                  >
                    {type}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] text-zinc-600">
              Leave all unchecked to ignore contract type. A stated type outside this list becomes a
              dealbreaker.
            </p>
          </div>

          <div className="mt-4 flex justify-end border-t border-borderSubtle pt-4">
            <Button variant="primary" icon="ph ph-check" onClick={() => void saveRules()} disabled={savingRules}>
              {savingRules ? "Saving…" : "Save hunt settings"}
            </Button>
          </div>
        </Card>

        <Card className="card-pad p-5">
          <CardHeader
            title="Appearance"
            subtitle="Stored in localStorage on this device."
            icon="ph ph-paint-brush"
            className="px-0 pt-0"
          />
          <div className="mt-4 space-y-2">
            <Toggle
              checked={appearance.compact}
              onChange={(compact) => onAppearanceChange({ ...appearance, compact })}
              label="Compact density"
              description="Tighter cards and smaller base text."
            />
            <Toggle
              checked={appearance.showDemo}
              onChange={(showDemo) => onAppearanceChange({ ...appearance, showDemo })}
              label="Show sample rows"
              description="Samples stay excluded from every count either way."
            />
            <Toggle
              checked={appearance.reduceMotion}
              onChange={(reduceMotion) => onAppearanceChange({ ...appearance, reduceMotion })}
              label="Reduce motion"
              description="Disable drawer and hover transitions."
            />
          </div>
        </Card>
      </div>

      <Card className="card-pad p-5">
        <CardHeader
          title="API tokens"
          subtitle="Scoped, hashed, and revocable. The raw value is shown exactly once."
          icon="ph ph-key"
          action={<Badge tone={activeTokens.length > 0 ? "green" : "neutral"}>{activeTokens.length} active</Badge>}
          className="px-0 pt-0"
        />
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-borderSubtle bg-canvas/50 p-3.5">
            <div className="grid gap-2.5 sm:grid-cols-2">
              <Field label="Token name">
                <Input
                  value={tokenName}
                  onChange={(event) => setTokenName(event.target.value)}
                  placeholder="Anchor Tab"
                />
              </Field>
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-500">Scopes</p>
                <div className="flex flex-wrap gap-1">
                  {TOKEN_SCOPES.map((scope) => {
                    const active = tokenScopes.includes(scope);
                    return (
                      <button
                        key={scope}
                        type="button"
                        onClick={() =>
                          setTokenScopes((current) =>
                            current.includes(scope)
                              ? current.filter((item) => item !== scope)
                              : [...current, scope],
                          )
                        }
                        className={cn(
                          "rounded-md border px-1.5 py-1 font-mono text-[10px] transition-colors",
                          active
                            ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                            : "border-borderSubtle bg-surface text-zinc-500",
                        )}
                      >
                        {scope}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <Button
              className="mt-3 w-full"
              variant="primary"
              icon="ph ph-plus"
              onClick={() => void createToken()}
              disabled={creatingToken}
            >
              {creatingToken ? "Creating…" : "Create token"}
            </Button>
            <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
              Use one token per client. Revoke it here if a device is lost. Legacy <code className="font-mono">API_TOKEN</code>{" "}
              keeps working for old MCP clients.
            </p>
          </div>

          <div className="space-y-2">
            {rawToken ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.07] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                    <i className="ph ph-warning text-sm text-amber-400" />
                    Copy this token now
                  </p>
                  <Button size="sm" variant="ghost" icon="ph ph-copy" onClick={() => void copy(rawToken, "Token")}>
                    Copy
                  </Button>
                </div>
                <code className="mt-2 block break-all rounded-lg border border-amber-500/20 bg-canvas px-2.5 py-2 font-mono text-[10px] text-amber-100">
                  {rawToken}
                </code>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-[10px] text-amber-200/70">
                    Only the hash is stored. This value cannot be recovered.
                  </p>
                  <button
                    type="button"
                    onClick={() => setRawToken("")}
                    className="text-[10px] font-medium text-amber-300 hover:text-amber-200"
                  >
                    Hide
                  </button>
                </div>
              </div>
            ) : null}

            {tokens.length === 0 ? (
              <p className="rounded-xl border border-dashed border-borderSubtle bg-canvas/40 px-3 py-6 text-center text-xs text-zinc-500">
                No tokens yet. Create one for the bookmarklet, Anchor Tab, or MCP.
              </p>
            ) : (
              tokens.map((token) => (
                <div
                  key={token.id}
                  className={cn(
                    "rounded-xl border border-borderSubtle bg-canvas/50 px-3 py-2.5",
                    token.revokedAt && "opacity-55",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-200">{token.name}</p>
                      <p className="font-mono text-[10px] text-zinc-500">cos_{token.prefix}…</p>
                    </div>
                    {token.revokedAt ? (
                      <Badge tone="red">Revoked</Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => void revokeToken(token)}
                        disabled={revokingId === token.id}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {token.scopes.map((scope) => (
                      <span
                        key={scope}
                        className="rounded border border-borderSubtle bg-surface px-1 py-0.5 font-mono text-[9px] text-zinc-500"
                      >
                        {scope}
                      </span>
                    ))}
                  </div>
                  <p className="mt-1 text-[10px] text-zinc-600">
                    Created {formatAddisDate(new Date(token.createdAt), { month: "short", day: "numeric" })}
                    {" · "}
                    {token.lastUsedAt
                      ? `Last used ${formatAddisDate(new Date(token.lastUsedAt), { month: "short", day: "numeric" })}`
                      : "Never used"}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="card-pad p-5">
          <CardHeader
            title="Sample data"
            subtitle="Opt-in only. Samples never touch real counts."
            icon="ph ph-flask"
            action={<Badge tone={demoCount > 0 ? "amber" : "neutral"}>{demoCount} sample</Badge>}
            className="px-0 pt-0"
          />
          <p className="mt-3 text-xs leading-relaxed text-zinc-500">
            Load a realistic pipeline to tour Today, Pipeline, Plan, and the job drawer. Sample rows use
            reserved <code className="font-mono">.invalid</code> URLs, so a real job can never dedupe into
            one. They are excluded from the goal ring, follow-ups due, Up next, pipeline counts, and every
            MCP tool.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button icon="ph ph-flask" onClick={() => void loadSamples()} disabled={sampleBusy}>
              {sampleBusy ? "Working…" : demoCount > 0 ? "Refresh samples" : "Load sample data"}
            </Button>
            <Button
              variant="danger"
              icon="ph ph-trash"
              onClick={() => void clearSamples()}
              disabled={sampleBusy || demoCount === 0}
            >
              Clear samples
            </Button>
          </div>
        </Card>

        <Card className="card-pad p-5">
          <CardHeader
            title="Integrations"
            subtitle="Basic Auth protects the UI. Every /api route verifies a bearer token."
            icon="ph ph-plugs-connected"
            className="px-0 pt-0"
          />
          <div className="mt-3 space-y-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">MCP endpoint</p>
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-borderSubtle bg-canvas px-2.5 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[10px] text-zinc-400">
                  {origin ? `${origin}/api/mcp` : "/api/mcp"}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(`${origin}/api/mcp`, "MCP endpoint")}
                  className="text-[10px] font-medium text-indigo-300 hover:text-indigo-200"
                >
                  Copy
                </button>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Intake endpoint</p>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-borderSubtle bg-canvas px-2.5 py-2 font-mono text-[9px] leading-relaxed text-zinc-500">
                {intakeExample}
              </pre>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">MCP tools</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {mcpTools.map((tool) => (
                  <span
                    key={tool.name}
                    title={tool.description}
                    className="rounded border border-borderSubtle bg-surface px-1.5 py-0.5 font-mono text-[9px] text-zinc-400"
                  >
                    {tool.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
