import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const API_SCOPES = ["intake:write", "jobs:read", "jobs:write", "mcp"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const DEFAULT_TOKEN_SCOPES: ApiScope[] = ["intake:write", "jobs:read", "mcp"];

export type GeneratedToken = {
  raw: string;
  prefix: string;
  tokenHash: string;
};

/** SHA-256 is sufficient for long random tokens; no bcrypt needed. */
export function hashToken(raw: string): string {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}

export function generateApiToken(): GeneratedToken {
  const prefix = randomBytes(4).toString("hex");
  const secret = randomBytes(32).toString("base64url");
  const raw = `cos_${prefix}_${secret}`;
  return { raw, prefix, tokenHash: hashToken(raw) };
}

export function parseApiToken(raw: string): { prefix: string; secret: string } | null {
  // base64url secrets may themselves contain "_", so only split at the prefix.
  const match = /^cos_([a-f0-9]{8})_(.+)$/i.exec(raw.trim());
  if (!match) return null;
  const [, prefix, secret] = match;
  if (secret.length < 20) return null;
  return { prefix: prefix.toLowerCase(), secret };
}

function safeEqualBuffers(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Compare two secrets without leaking length or content through timing. */
export function constantTimeEqualStrings(a: string, b: string): boolean {
  return safeEqualBuffers(
    createHash("sha256").update(a, "utf8").digest(),
    createHash("sha256").update(b, "utf8").digest(),
  );
}

export function verifyTokenHash(raw: string, storedHash: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(storedHash)) return false;
  return safeEqualBuffers(Buffer.from(hashToken(raw), "hex"), Buffer.from(storedHash, "hex"));
}

export function normalizeScopes(input: unknown): ApiScope[] {
  if (!Array.isArray(input)) return [...DEFAULT_TOKEN_SCOPES];
  const scopes = input.filter(
    (value): value is ApiScope =>
      typeof value === "string" && (API_SCOPES as readonly string[]).includes(value),
  );
  return scopes.length > 0 ? [...new Set(scopes)] : [...DEFAULT_TOKEN_SCOPES];
}

export function hasScope(scopes: readonly string[], required: string): boolean {
  return scopes.includes("*") || scopes.includes(required);
}

export function tokenDisplayPrefix(prefix: string): string {
  return `cos_${prefix}…`;
}
