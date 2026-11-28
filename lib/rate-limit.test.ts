import { describe, expect, it } from "vitest";
import { checkRateLimit, resetRateLimits } from "./rate-limit";

describe("checkRateLimit", () => {
  it("allows up to the limit inside the window", () => {
    resetRateLimits();
    const now = 1_000_000;
    expect(checkRateLimit("k", 2, 60_000, now).allowed).toBe(true);
    expect(checkRateLimit("k", 2, 60_000, now + 1).allowed).toBe(true);
    const blocked = checkRateLimit("k", 2, 60_000, now + 2);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.resetAt).toBe(now + 60_000);
  });

  it("slides the window", () => {
    resetRateLimits();
    expect(checkRateLimit("k", 1, 1_000, 0).allowed).toBe(true);
    expect(checkRateLimit("k", 1, 1_000, 999).allowed).toBe(false);
    expect(checkRateLimit("k", 1, 1_000, 1_001).allowed).toBe(true);
  });

  it("keeps keys independent", () => {
    resetRateLimits();
    expect(checkRateLimit("a", 1, 1_000, 0).allowed).toBe(true);
    expect(checkRateLimit("b", 1, 1_000, 0).allowed).toBe(true);
    expect(checkRateLimit("a", 1, 1_000, 1).allowed).toBe(false);
  });
});
