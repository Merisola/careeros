// Pure, deterministic location-eligibility matrix. No I/O, no settings access.
//
// A job is "location eligible" when Meron (in Ethiopia) can actually take it.
// The answer is computed from three composite signals instead of the old binary
// `hiresEthiopia` gate:
//   - locationScope:    ethiopia | global | restricted_other | unknown
//   - workMode:         Remote | Hybrid | On-Site (or unknown)
//   - offersRelocation: true | false | null (silence = null)

export const LOCATION_SCOPES = ["ethiopia", "global", "restricted_other", "unknown"] as const;
export type LocationScope = (typeof LOCATION_SCOPES)[number];

export const WORK_MODES = ["Remote", "Hybrid", "On-Site"] as const;
export type KnownWorkMode = (typeof WORK_MODES)[number];

/**
 * `""` and `"Remote (Preferred)"` are unknown for the matrix, not `Remote`.
 * Only an explicitly recognised work mode participates in a verdict.
 */
export function normalizeWorkModeForMatrix(
  workMode: string | null | undefined,
): KnownWorkMode | null {
  if (!workMode) return null;
  const value = workMode.trim();
  return (WORK_MODES as readonly string[]).includes(value) ? (value as KnownWorkMode) : null;
}

export type LocationEligibilityInput = {
  locationScope: LocationScope | null | undefined;
  workMode: string | null | undefined;
  offersRelocation: boolean | null | undefined;
  locationCountry?: string | null;
};

/**
 * Determinstic matrix. Returns null when eligibility cannot be determined
 * (an unknown signal); null never blocks, it surfaces for review.
 *
 *   ethiopia         → true (any work mode)
 *   restricted_other → offersRelocation === true  (relocation unlocks every
 *                      work mode, including locked Remote roles)
 *   global           → Remote only
 *   unknown / null   → null
 */
export function isLocationEligible(input: LocationEligibilityInput): boolean | null {
  const scope = input.locationScope ?? null;
  if (scope === null || scope === "unknown") return null;
  if (scope === "ethiopia") return true;
  if (scope === "restricted_other") return input.offersRelocation === true;

  // scope === "global"
  const workMode = normalizeWorkModeForMatrix(input.workMode);
  if (workMode === null) return null;
  return workMode === "Remote";
}

/** Human-readable reason for a false/null verdict (empty string when eligible). */
export function eligibilityReason(input: LocationEligibilityInput): string {
  const scope = input.locationScope ?? null;
  if (scope === null || scope === "unknown") return "Location eligibility not stated";
  if (scope === "ethiopia") return "";

  if (scope === "restricted_other") {
    if (input.offersRelocation === true) return "";
    const place = input.locationCountry?.trim() || "another country/region";
    return `Restricted to ${place} — no relocation offered`;
  }

  // global
  const workMode = normalizeWorkModeForMatrix(input.workMode);
  if (workMode === null) return "Work mode not stated";
  return workMode === "Remote" ? "" : "Global scope but the role is not remote";
}
