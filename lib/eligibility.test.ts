import { describe, expect, it } from "vitest";
import {
  eligibilityReason,
  isLocationEligible,
  normalizeWorkModeForMatrix,
  type LocationEligibilityInput,
} from "./eligibility";

const input = (
  locationScope: LocationEligibilityInput["locationScope"],
  workMode: string,
  offersRelocation: boolean | null = null,
  locationCountry: string | null = null,
): LocationEligibilityInput => ({ locationScope, workMode, offersRelocation, locationCountry });

describe("normalizeWorkModeForMatrix", () => {
  it("treats blank and the placeholder as unknown", () => {
    expect(normalizeWorkModeForMatrix("")).toBeNull();
    expect(normalizeWorkModeForMatrix("Remote (Preferred)")).toBeNull();
    expect(normalizeWorkModeForMatrix(null)).toBeNull();
    expect(normalizeWorkModeForMatrix("  ")).toBeNull();
    expect(normalizeWorkModeForMatrix("Mars")).toBeNull();
  });

  it("recognises the three real work modes", () => {
    expect(normalizeWorkModeForMatrix("Remote")).toBe("Remote");
    expect(normalizeWorkModeForMatrix("Hybrid")).toBe("Hybrid");
    expect(normalizeWorkModeForMatrix("On-Site")).toBe("On-Site");
  });
});

describe("isLocationEligible matrix", () => {
  it("ethiopia is eligible across every work mode", () => {
    expect(isLocationEligible(input("ethiopia", "Remote"))).toBe(true);
    expect(isLocationEligible(input("ethiopia", "Hybrid"))).toBe(true);
    expect(isLocationEligible(input("ethiopia", "On-Site"))).toBe(true);
    // Even with an unknown work mode, the scope alone is enough.
    expect(isLocationEligible(input("ethiopia", ""))).toBe(true);
  });

  it("global is eligible only when remote", () => {
    expect(isLocationEligible(input("global", "Remote"))).toBe(true);
    expect(isLocationEligible(input("global", "Hybrid"))).toBe(false);
    expect(isLocationEligible(input("global", "On-Site"))).toBe(false);
  });

  it("global with an unknown work mode is unknown, not a block", () => {
    expect(isLocationEligible(input("global", ""))).toBeNull();
    expect(isLocationEligible(input("global", "Remote (Preferred)"))).toBeNull();
  });

  it("restricted_other with relocation offered is eligible across ALL work modes", () => {
    expect(isLocationEligible(input("restricted_other", "Remote", true))).toBe(true);
    expect(isLocationEligible(input("restricted_other", "Hybrid", true))).toBe(true);
    expect(isLocationEligible(input("restricted_other", "On-Site", true))).toBe(true);
  });

  it("restricted_other without relocation is blocked across every work mode", () => {
    expect(isLocationEligible(input("restricted_other", "Remote", false))).toBe(false);
    expect(isLocationEligible(input("restricted_other", "Hybrid", false))).toBe(false);
    expect(isLocationEligible(input("restricted_other", "On-Site", false))).toBe(false);
    // Silence (null) is treated as "not offered" for a locked region.
    expect(isLocationEligible(input("restricted_other", "Remote", null))).toBe(false);
    expect(isLocationEligible(input("restricted_other", "On-Site", null))).toBe(false);
  });

  it("unknown or null scope is never a verdict", () => {
    expect(isLocationEligible(input("unknown", "Remote"))).toBeNull();
    expect(isLocationEligible(input(null, "Remote"))).toBeNull();
    expect(isLocationEligible(input(null, ""))).toBeNull();
  });
});

describe("eligibilityReason", () => {
  it("names the locked region and the missing relocation", () => {
    expect(eligibilityReason(input("restricted_other", "Remote", false, "United States"))).toBe(
      "Restricted to United States — no relocation offered",
    );
    expect(eligibilityReason(input("restricted_other", "Hybrid", null))).toBe(
      "Restricted to another country/region — no relocation offered",
    );
  });

  it("is empty for every eligible combination", () => {
    expect(eligibilityReason(input("ethiopia", "On-Site"))).toBe("");
    expect(eligibilityReason(input("global", "Remote"))).toBe("");
    expect(eligibilityReason(input("restricted_other", "On-Site", true, "UK"))).toBe("");
  });

  it("describes the unknown cases", () => {
    expect(eligibilityReason(input("unknown", "Remote"))).toBe("Location eligibility not stated");
    expect(eligibilityReason(input("global", ""))).toBe("Work mode not stated");
    expect(eligibilityReason(input("global", "Hybrid"))).toBe(
      "Global scope but the role is not remote",
    );
  });
});
