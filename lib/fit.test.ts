import { describe, expect, it } from "vitest";
import { evaluateDealbreakers, evaluateFit } from "./fit";
import { DEFAULT_HUNT_SETTINGS, parseHuntSettings } from "./settings";

const strict = {
  enforceLocationEligibility: true,
  minPayUsdMonth: 3000,
  maxTzGapHours: 5,
  contractTypes: ["Full-time" as const],
};

describe("three-state dealbreakers", () => {
  it("never blocks on unknown values", () => {
    const result = evaluateDealbreakers(
      { hiresEthiopia: null, payUsdMonth: null, tzGapHours: null, contractType: null },
      strict,
    );
    expect(result.dealbreakers).toEqual([]);
    expect(result.unknowns).toEqual([
      "Location eligibility not stated",
      "Pay not stated",
      "Timezone gap not stated",
      "Contract type not stated",
    ]);
  });

  it("blocks only explicitly failing facts", () => {
    const result = evaluateDealbreakers(
      {
        hiresEthiopia: false,
        payUsdMonth: 2500,
        tzGapHours: 8,
        contractType: "Contract",
        locationScope: "restricted_other",
        workMode: "Remote",
        offersRelocation: null,
      },
      strict,
    );
    expect(result.dealbreakers).toHaveLength(4);
    expect(result.dealbreakers).toContain("Restricted to another country/region — no relocation offered");
    expect(result.unknowns).toEqual([]);
  });

  it("passes explicitly good facts", () => {
    const result = evaluateDealbreakers(
      {
        hiresEthiopia: true,
        payUsdMonth: 4500,
        tzGapHours: 2,
        contractType: "full time",
        locationScope: "global",
        workMode: "Remote",
        offersRelocation: null,
      },
      strict,
    );
    expect(result).toEqual({ dealbreakers: [], unknowns: [] });
  });

  it("treats a disabled preference as no check", () => {
    const result = evaluateDealbreakers(
      { hiresEthiopia: false, payUsdMonth: 1, tzGapHours: 12, contractType: "Contract" },
      DEFAULT_HUNT_SETTINGS.dealbreakers,
    );
    expect(result).toEqual({ dealbreakers: [], unknowns: [] });
  });

  it("marks a job blocked only when a dealbreaker is explicit", () => {
    const job = {
      hiresEthiopia: null,
      payUsdMonth: 2000,
      tzGapHours: null,
      contractType: null,
      fitScore: 8.2,
      keywords: ["SQL"],
      missing: [],
    };
    const result = evaluateFit(job, strict);
    expect(result.blocked).toBe(true);
    expect(result.dealbreakers).toEqual(["Pay $2,000/mo is below $3,000/mo"]);
    expect(result.unknowns).toContain("Location eligibility not stated");
  });
});

describe("location eligibility matrix inside dealbreakers", () => {
  it("restricted_other with relocation offered is never blocked", () => {
    for (const workMode of ["Remote", "Hybrid", "On-Site"]) {
      const result = evaluateDealbreakers(
        {
          hiresEthiopia: false,
          payUsdMonth: null,
          tzGapHours: null,
          contractType: null,
          locationScope: "restricted_other",
          offersRelocation: true,
          workMode,
          locationCountry: "United States",
        },
        strict,
      );
      expect(result.dealbreakers).toEqual([]);
      expect(result.unknowns).toEqual([
        "Pay not stated",
        "Timezone gap not stated",
        "Contract type not stated",
      ]);
    }
  });

  it("ethiopia and global remote are eligible", () => {
    expect(
      evaluateDealbreakers(
        {
          hiresEthiopia: null,
          payUsdMonth: null,
          tzGapHours: null,
          contractType: null,
          locationScope: "ethiopia",
          workMode: "On-Site",
        },
        strict,
      ).dealbreakers,
    ).toEqual([]);
    expect(
      evaluateDealbreakers(
        {
          hiresEthiopia: null,
          payUsdMonth: null,
          tzGapHours: null,
          contractType: null,
          locationScope: "global",
          workMode: "Remote",
        },
        strict,
      ).dealbreakers,
    ).toEqual([]);
  });
});

describe("parseHuntSettings", () => {
  it("defaults safely", () => {
    expect(parseHuntSettings(null)).toEqual(DEFAULT_HUNT_SETTINGS);
  });

  it("clamps and validates values", () => {
    const parsed = parseHuntSettings({
      weeklyGoal: 999,
      dealbreakers: {
        enforceLocationEligibility: "yes",
        minPayUsdMonth: -5,
        maxTzGapHours: 99,
        contractTypes: ["Full-time", "Nonsense", "Full-time"],
      },
    });
    expect(parsed.weeklyGoal).toBe(100);
    expect(parsed.dealbreakers.enforceLocationEligibility).toBe(false);
    expect(parsed.dealbreakers.minPayUsdMonth).toBeNull();
    expect(parsed.dealbreakers.maxTzGapHours).toBe(12);
    expect(parsed.dealbreakers.contractTypes).toEqual(["Full-time"]);
  });

  it("accepts the legacy requireHiresEthiopia alias", () => {
    expect(
      parseHuntSettings({ dealbreakers: { requireHiresEthiopia: true } }).dealbreakers
        .enforceLocationEligibility,
    ).toBe(true);
    // New key wins over the alias.
    expect(
      parseHuntSettings({
        dealbreakers: { requireHiresEthiopia: true, enforceLocationEligibility: false },
      }).dealbreakers.enforceLocationEligibility,
    ).toBe(false);
  });
});
