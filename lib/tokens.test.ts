import { describe, expect, it } from "vitest";
import {
  API_SCOPES,
  constantTimeEqualStrings,
  generateApiToken,
  hasScope,
  hashToken,
  normalizeScopes,
  parseApiToken,
  verifyTokenHash,
} from "./tokens";

describe("API tokens", () => {
  it("generates a one-time raw token with a visible prefix", () => {
    const token = generateApiToken();
    expect(token.raw).toMatch(/^cos_[a-f0-9]{8}_[A-Za-z0-9_-]{20,}$/);
    expect(token.prefix).toMatch(/^[a-f0-9]{8}$/);
    expect(token.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(parseApiToken(token.raw)).toEqual({
      prefix: token.prefix,
      secret: token.raw.split("_").slice(2).join("_"),
    });
  });

  it("stores only a hash and verifies in constant time", () => {
    const token = generateApiToken();
    expect(verifyTokenHash(token.raw, token.tokenHash)).toBe(true);
    expect(verifyTokenHash(token.raw + "x", token.tokenHash)).toBe(false);
    expect(verifyTokenHash(token.raw, "not-a-hash")).toBe(false);
    expect(hashToken(token.raw)).toBe(token.tokenHash);
  });

  it("compares strings without an early length exit", () => {
    expect(constantTimeEqualStrings("same", "same")).toBe(true);
    expect(constantTimeEqualStrings("same", "different")).toBe(false);
  });

  it("rejects malformed tokens", () => {
    expect(parseApiToken("nope")).toBeNull();
    expect(parseApiToken("cos_short_secret")).toBeNull();
    expect(parseApiToken("bearer_cos_12345678_secret")).toBeNull();
  });

  it("normalises scopes and checks them", () => {
    expect(normalizeScopes(["mcp", "mcp", "nonsense"])).toEqual(["mcp"]);
    expect(normalizeScopes([])).toEqual(["intake:write", "jobs:read", "mcp"]);
    expect(normalizeScopes("mcp")).toEqual(["intake:write", "jobs:read", "mcp"]);
    expect(hasScope(["mcp"], "mcp")).toBe(true);
    expect(hasScope(["mcp"], "jobs:write")).toBe(false);
    expect(hasScope(["*"], "anything")).toBe(true);
    expect(API_SCOPES).toContain("intake:write");
  });
});
