import { describe, expect, it } from "vitest";
import { evaluateDealbreakers, evaluateFit } from "./fit";
import { DEFAULT_HUNT_SETTINGS, parseHuntSettings } from "./settings";

const strict = {
  requireHiresEthiopia: true,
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
      "Ethiopia hiring not stated",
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
      },
      strict,
    );
    expect(result.dealbreakers).toHaveLength(4);
    expect(result.unknowns).toEqual([]);
  });

  it("passes explicitly good facts", () => {
    const result = evaluateDealbreakers(
      {
        hiresEthiopia: true,
        payUsdMonth: 4500,
        tzGapHours: 2,
        contractType: "full time",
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
    expect(result.unknowns).toContain("Ethiopia hiring not stated");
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
        requireHiresEthiopia: "yes",
        minPayUsdMonth: -5,
        maxTzGapHours: 99,
        contractTypes: ["Full-time", "Nonsense", "Full-time"],
      },
    });
    expect(parsed.weeklyGoal).toBe(100);
    expect(parsed.dealbreakers.requireHiresEthiopia).toBe(false);
    expect(parsed.dealbreakers.minPayUsdMonth).toBeNull();
    expect(parsed.dealbreakers.maxTzGapHours).toBe(12);
    expect(parsed.dealbreakers.contractTypes).toEqual(["Full-time"]);
  });
});
