import { beforeAll, describe, expect, it } from "vitest";
import {
  SESSION_MAX_AGE,
  createSessionToken,
  safeNextPath,
  verifySessionToken,
} from "./session";

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-for-session";
});

describe("session tokens", () => {
  it("signs and verifies a token for meron with a 30-day lifetime", async () => {
    const now = Date.now();
    const token = await createSessionToken(now);
    const payload = await verifySessionToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe("meron");
    expect(payload?.exp).toBe(Math.floor(now / 1000) + SESSION_MAX_AGE);
  });

  it("rejects a tampered token", async () => {
    const token = await createSessionToken();
    const [body, signature] = token.split(".");
    const forged = `${body}.${signature.slice(0, -2)}xx`;
    expect(await verifySessionToken(forged)).toBeNull();
  });

  it("rejects null and expired tokens", async () => {
    expect(await verifySessionToken(null)).toBeNull();
    const expired = await createSessionToken(Date.now() - SESSION_MAX_AGE * 1000 - 60_000);
    expect(await verifySessionToken(expired)).toBeNull();
  });
});

describe("safeNextPath", () => {
  it("only allows same-origin relative paths", () => {
    expect(safeNextPath("/classic")).toBe("/classic");
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("not-a-path")).toBe("/");
  });
});
