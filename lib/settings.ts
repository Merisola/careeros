export const CONTRACT_TYPES = [
  "Full-time",
  "Part-time",
  "Contract",
  "Temporary",
  "Internship",
  "Freelance",
] as const;

export type ContractType = (typeof CONTRACT_TYPES)[number];

export type DealbreakerSettings = {
  /** Enforce the composite location-eligibility matrix (was `requireHiresEthiopia`). */
  enforceLocationEligibility: boolean;
  minPayUsdMonth: number | null;
  maxTzGapHours: number | null;
  contractTypes: ContractType[];
};

export type HuntSettings = {
  weeklyGoal: number;
  dealbreakers: DealbreakerSettings;
};

export const DEFAULT_HUNT_SETTINGS: HuntSettings = {
  weeklyGoal: 10,
  dealbreakers: {
    enforceLocationEligibility: false,
    minPayUsdMonth: null,
    maxTzGapHours: null,
    contractTypes: [],
  },
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function parseHuntSettings(value: unknown): HuntSettings {
  if (!isRecord(value)) return structuredClone(DEFAULT_HUNT_SETTINGS);
  const raw = isRecord(value.dealbreakers) ? value.dealbreakers : {};
  const goal = asNumber(value.weeklyGoal);

  const contractTypes = Array.isArray(raw.contractTypes)
    ? raw.contractTypes.filter(
        (v): v is ContractType =>
          typeof v === "string" && (CONTRACT_TYPES as readonly string[]).includes(v),
      )
    : [];

  const minPay = asNumber(raw.minPayUsdMonth);
  const maxTz = asNumber(raw.maxTzGapHours);

  // New key wins; legacy `requireHiresEthiopia` is accepted as an alias.
  const enforceLocationEligibility =
    typeof raw.enforceLocationEligibility === "boolean"
      ? raw.enforceLocationEligibility
      : typeof raw.requireHiresEthiopia === "boolean"
        ? raw.requireHiresEthiopia
        : DEFAULT_HUNT_SETTINGS.dealbreakers.enforceLocationEligibility;

  return {
    weeklyGoal:
      goal !== null && Number.isFinite(goal)
        ? Math.max(1, Math.min(100, Math.round(goal)))
        : DEFAULT_HUNT_SETTINGS.weeklyGoal,
    dealbreakers: {
      enforceLocationEligibility,
      minPayUsdMonth: minPay !== null && minPay > 0 ? Math.round(minPay) : null,
      maxTzGapHours: maxTz !== null && maxTz >= 0 ? Math.min(12, Math.round(maxTz)) : null,
      contractTypes: [...new Set(contractTypes)],
    },
  };
}

export function mergeHuntSettings(current: unknown, patch: unknown): HuntSettings {
  const base = parseHuntSettings(current);
  if (!isRecord(patch)) return base;
  return parseHuntSettings({
    ...base,
    ...patch,
    dealbreakers: {
      ...base.dealbreakers,
      ...(isRecord(patch.dealbreakers) ? patch.dealbreakers : {}),
    },
  });
}
