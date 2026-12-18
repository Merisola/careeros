import { isLocationEligible, eligibilityReason, type LocationScope } from "./eligibility";
import type { ContractType, DealbreakerSettings } from "./settings";
import { CONTRACT_TYPES } from "./settings";

export type DealbreakerFields = {
  hiresEthiopia: boolean | null;
  payUsdMonth: number | null;
  tzGapHours: number | null;
  contractType: string | null;
  /** Composite location signals (added after the binary Ethiopia gate). */
  locationScope?: LocationScope | null;
  offersRelocation?: boolean | null;
  workMode?: string | null;
  locationCountry?: string | null;
};

export type FitInput = DealbreakerFields & {
  fitScore: number | null;
  keywords: string[];
  missing: string[];
};

export type FitResult = {
  fitScore: number | null;
  matchedSkills: string[];
  missingSkills: string[];
  /** Explicitly stated facts that fail a configured dealbreaker. */
  dealbreakers: string[];
  /** Active preferences where the job's value is null. Unknown never blocks. */
  unknowns: string[];
  blocked: boolean;
};

export const GAP_TERMS = [
  "Kubernetes",
  "GraphQL",
  "SOC2",
  "Terraform",
  "AWS",
  "FHIR",
  "Salesforce",
  "HubSpot",
];

export function computeFitScore(
  jdText: string,
  profileTags: string[],
  gaps: string[] = GAP_TERMS,
): { fitScore: number | null; keywords: string[]; missing: string[] } {
  const tags = [...new Set(profileTags.filter(Boolean))];
  const text = jdText.toLowerCase();
  const keywords = tags.filter((tag) => text.includes(tag.toLowerCase()));
  const missing = gaps.filter(
    (gap) => text.includes(gap.toLowerCase()) && !tags.some((tag) => tag.toLowerCase() === gap.toLowerCase()),
  );
  const fitScore = tags.length
    ? +Math.min(
        10,
        4 + (keywords.length / Math.max(6, Math.min(tags.length, 12))) * 6 - missing.length * 0.4,
      ).toFixed(1)
    : null;
  return { fitScore, keywords, missing };
}

export function normalizeContractType(value: string | null | undefined): ContractType | null {
  if (!value) return null;
  const v = value.toLowerCase().replace(/[_\s]+/g, "-");
  if (v.includes("full")) return "Full-time";
  if (v.includes("part")) return "Part-time";
  if (v.includes("intern")) return "Internship";
  if (v.includes("temp")) return "Temporary";
  if (v.includes("freelance")) return "Freelance";
  if (v.includes("contract") || v.includes("consult")) return "Contract";
  return null;
}

/**
 * Evaluate three-state dealbreakers. A null value means "not stated" and is
 * reported as unknown, never as a failure. Only explicit facts can block.
 */
export function evaluateDealbreakers(
  job: DealbreakerFields,
  prefs: DealbreakerSettings,
): { dealbreakers: string[]; unknowns: string[] } {
  const dealbreakers: string[] = [];
  const unknowns: string[] = [];

  if (prefs.enforceLocationEligibility) {
    const location = {
      locationScope: job.locationScope ?? null,
      workMode: job.workMode ?? null,
      offersRelocation: job.offersRelocation ?? null,
      locationCountry: job.locationCountry ?? null,
    };
    const eligible = isLocationEligible(location);
    if (eligible === false) {
      dealbreakers.push(eligibilityReason(location));
    } else if (eligible === null) {
      unknowns.push("Location eligibility not stated");
    }
  }

  if (prefs.minPayUsdMonth !== null && prefs.minPayUsdMonth > 0) {
    if (job.payUsdMonth !== null && job.payUsdMonth < prefs.minPayUsdMonth) {
      dealbreakers.push(
        `Pay $${job.payUsdMonth.toLocaleString("en-US")}/mo is below $${prefs.minPayUsdMonth.toLocaleString("en-US")}/mo`,
      );
    } else if (job.payUsdMonth === null) {
      unknowns.push("Pay not stated");
    }
  }

  if (prefs.maxTzGapHours !== null) {
    if (job.tzGapHours !== null && job.tzGapHours > prefs.maxTzGapHours) {
      dealbreakers.push(
        `${job.tzGapHours}h timezone gap exceeds ${prefs.maxTzGapHours}h`,
      );
    } else if (job.tzGapHours === null) {
      unknowns.push("Timezone gap not stated");
    }
  }

  if (prefs.contractTypes.length > 0) {
    const type = normalizeContractType(job.contractType);
    if (type === null) {
      unknowns.push("Contract type not stated");
    } else if (!prefs.contractTypes.includes(type)) {
      dealbreakers.push(`${type} is not a preferred contract type`);
    }
  }

  return { dealbreakers, unknowns };
}

export function evaluateFit(job: FitInput, prefs: DealbreakerSettings): FitResult {
  const { dealbreakers, unknowns } = evaluateDealbreakers(job, prefs);
  return {
    fitScore: job.fitScore,
    matchedSkills: job.keywords,
    missingSkills: job.missing,
    dealbreakers,
    unknowns,
    blocked: dealbreakers.length > 0,
  };
}

export function contractTypesForDisplay(): readonly string[] {
  return CONTRACT_TYPES;
}
