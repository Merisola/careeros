/**
 * OpenAI-compatible chat helper shared by kit tailoring and the optional
 * skill-adjacency fallback. Supports a priority-ordered fallback chain across
 * free providers so a single provider's rate limit, timeout, or malformed
 * response never kills a request — it rolls to the next provider.
 */

export class LlmError extends Error {
  failures: LlmFailure[];
  constructor(message: string, failures: LlmFailure[] = []) {
    super(message);
    this.name = "LlmError";
    this.failures = failures;
  }
}

export type LlmFailureKind = "http" | "json" | "schema" | "error";
export type LlmFailure = { provider: string; kind: LlmFailureKind; message: string };

export type LlmProvider = {
  name: string;
  apiKey: string;
  base: string;
  model: string;
  /** Per-provider max output tokens. Models differ widely (Cloudflare's 8B caps at 8k). */
  maxTokens: number;
};

export type ChatJsonResult = {
  data: unknown;
  /** Name of the provider that produced the winning response. */
  provider: string;
  /** Providers that were tried (and failed) before the winner. */
  fallbacks: string[];
  /** Why each failed provider (and each soft retry) was rejected. */
  failures: LlmFailure[];
  ms: number;
};

/**
 * Snappy per-attempt timeout and a shared budget for the whole fallback chain.
 * Worst case is ~TOTAL_BUDGET_MS no matter how many providers are configured,
 * so interactive calls don't leave a user staring at a spinner for a minute.
 */
const PER_ATTEMPT_MS = 15_000;
const TOTAL_BUDGET_MS = 35_000;
/** Longest we will wait on a Retry-After/backoff for one provider. */
const MAX_BACKOFF_MS = 2_500;

type ProviderDef = {
  name: string;
  keyEnv: string;
  modelEnv: string;
  baseEnv: string;
  defaultBase: string;
  defaultModel: string;
  /** Optional env var holding an account/tenant id interpolated into the base URL as `{ACCOUNT_ID}`. */
  accountIdEnv?: string;
  /** Per-provider max output tokens (defaults to DEFAULT_MAX_TOKENS). */
  maxTokens?: number;
};

const DEFAULT_MAX_TOKENS = 16_384;

// Priority order: Groq (fast, works) → Cerebras → Mistral → Cloudflare → Cohere
// → Gemini → legacy OpenAI. First success wins; a slow or rate-limited provider
// rolls to the next.
const PROVIDER_DEFS: ProviderDef[] = [
  {
    name: "groq",
    keyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    baseEnv: "GROQ_BASE_URL",
    defaultBase: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-20b",
    // Reasoning model: leave headroom for chain-of-thought + the JSON body.
    maxTokens: 32_768,
  },
  {
    name: "cerebras",
    keyEnv: "CEREBRAS_API_KEY",
    modelEnv: "CEREBRAS_MODEL",
    baseEnv: "CEREBRAS_BASE_URL",
    defaultBase: "https://api.cerebras.ai/v1",
    defaultModel: "qwen-3.8-27b",
  },
  {
    name: "mistral",
    keyEnv: "MISTRAL_API_KEY",
    modelEnv: "MISTRAL_MODEL",
    baseEnv: "MISTRAL_BASE_URL",
    defaultBase: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
  },
  {
    name: "cloudflare",
    keyEnv: "CLOUDFLARE_API_TOKEN",
    modelEnv: "CLOUDFLARE_MODEL",
    baseEnv: "CLOUDFLARE_BASE_URL",
    defaultBase: "https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1",
    defaultModel: "@cf/meta/llama-3.1-8b-instruct",
    accountIdEnv: "CLOUDFLARE_ACCOUNT_ID",
    // Llama 3.1 8B caps output at 8k tokens.
    maxTokens: 8_192,
  },
  {
    name: "cohere",
    keyEnv: "COHERE_API_KEY",
    modelEnv: "COHERE_MODEL",
    baseEnv: "COHERE_BASE_URL",
    defaultBase: "https://api.cohere.ai/compatibility/v1",
    defaultModel: "command-a-03-2025",
  },
  {
    name: "gemini",
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    baseEnv: "GEMINI_BASE_URL",
    defaultBase: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultModel: "models/gemini-flash-lite-latest",
  },
  {
    name: "openrouter",
    keyEnv: "OPENROUTER_API_KEY",
    modelEnv: "OPENROUTER_MODEL",
    baseEnv: "OPENROUTER_BASE_URL",
    defaultBase: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-oss-20b:free",
  },
];

function disabled(): boolean {
  return process.env.LLM_DISABLED === "1" || process.env.LLM_MODE === "off";
}

/** Every configured provider, in priority order. */
export function llmConfigs(): LlmProvider[] {
  if (disabled()) return [];

  const providers: LlmProvider[] = [];
  for (const def of PROVIDER_DEFS) {
    const apiKey = process.env[def.keyEnv];
    if (!apiKey) continue;

    let base = (process.env[def.baseEnv] || def.defaultBase).replace(/\/+$/, "");
    if (def.accountIdEnv) {
      const accountId = process.env[def.accountIdEnv];
      if (accountId) {
        base = base.replace(/\{ACCOUNT_ID\}/g, accountId);
      } else if (base.includes("{ACCOUNT_ID}")) {
        continue; // can't build the provider URL without the account id
      }
    }

    providers.push({
      name: def.name,
      apiKey,
      base,
      model: process.env[def.modelEnv] || def.defaultModel,
      maxTokens: def.maxTokens ?? DEFAULT_MAX_TOKENS,
    });
  }

  // Legacy single-key config stays as a final fallback.
  const legacyKey = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY;
  if (legacyKey) {
    providers.push({
      name: "openai",
      apiKey: legacyKey,
      base: (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
      model: process.env.LLM_MODEL || "gpt-4o-mini",
      maxTokens: DEFAULT_MAX_TOKENS,
    });
  }

  return providers;
}

/** First configured provider, for back-compat truthiness checks. */
export function llmConfig(): LlmProvider | null {
  return llmConfigs()[0] ?? null;
}

export function llmAvailable(): boolean {
  return llmConfigs().length > 0;
}

export type ChatJsonOptions = {
  /**
   * Optional schema check. Throwing here rejects THIS provider's response and
   * lets the loop fall through to the next provider, instead of crashing.
   */
  validate?: (data: unknown) => void;
};

function extractContent(payload: unknown): string {
  const parsed = payload as {
    choices?: {
      message?: { content?: string; reasoning?: string; reasoning_content?: string };
    }[];
  };
  const message = parsed.choices?.[0]?.message;
  if (!message) return "";
  // Reasoning models (e.g. Groq gpt-oss) can leave `content` empty and put the
  // answer in a reasoning field. Prefer content, fall back to reasoning.
  return message.content || message.reasoning || message.reasoning_content || "";
}

/**
 * Reasoning models occasionally emit almost-valid JSON (trailing commas, a
 * stray quote between array elements). Strip trailing commas, and if the whole
 * body isn't clean JSON, recover the first balanced `{...}` object before
 * giving up.
 */
function stripTrailingCommas(text: string): string {
  return text.replace(/,(\s*[}\]])/g, "$1");
}

function parseJsonLoose(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  for (const candidate of [cleaned, stripTrailingCommas(cleaned)]) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next repair
    }
  }

  const start = cleaned.indexOf("{");
  if (start === -1) throw new Error("no JSON object found");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        const slice = cleaned.slice(start, i + 1);
        try {
          return JSON.parse(slice);
        } catch {
          return JSON.parse(stripTrailingCommas(slice));
        }
      }
    }
  }
  throw new Error("unbalanced JSON object");
}

type ProviderAttempt =
  | { ok: true; data: unknown }
  | {
      ok: false;
      kind: "http" | "json" | "schema" | "error";
      message: string;
      /** HTTP status, when kind === "http". */
      status?: number;
      /** Server-requested wait before retrying (Retry-After), if any. */
      retryAfterMs?: number;
      /** True when retrying the same provider after a short backoff may work. */
      retryable?: boolean;
    };

/** Parse a Retry-After header: either delta-seconds or an HTTP date. */
function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const at = Date.parse(trimmed);
  if (Number.isFinite(at)) return Math.max(0, at - Date.now());
  return undefined;
}

/** Pull a concise error message out of a provider's error body. */
function summarizeErrorBody(raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return "";
  try {
    const parsed = JSON.parse(raw) as {
      error?: string | { message?: unknown; code?: unknown };
      message?: unknown;
    };
    const fromError =
      typeof parsed?.error === "string"
        ? parsed.error
        : typeof parsed?.error?.message === "string"
          ? parsed.error.message
          : "";
    const fallback = typeof parsed?.message === "string" ? parsed.message : "";
    const msg = (fromError || fallback).replace(/\s+/g, " ").trim();
    if (msg) return msg.slice(0, 240);
  } catch {
    // not JSON — fall through to the raw snippet
  }
  return text.slice(0, 240);
}

async function callProvider(
  provider: LlmProvider,
  system: string,
  user: string,
  timeoutMs: number,
  validate?: (data: unknown) => void,
): Promise<ProviderAttempt> {
  try {
    const response = await fetch(`${provider.base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.2,
        // Reasoning models (e.g. Groq gpt-oss) spend their output budget on a
        // chain-of-thought; a generous cap stops them from truncating the JSON.
        max_tokens: provider.maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      let rawBody = "";
      try {
        rawBody = await response.text();
      } catch {
        // ignore unreadable error bodies
      }
      const detail = summarizeErrorBody(rawBody);
      const status = response.status;
      // 429/503/5xx are transient enough to retry the same provider briefly;
      // other 4xx (bad key, unknown model) will never succeed on retry.
      const retryable = status === 429 || status === 503 || status >= 500 || status === 408;
      return {
        ok: false,
        kind: "http",
        status,
        message: `HTTP ${status}${detail ? `: ${detail}` : ""}`,
        retryAfterMs: parseRetryAfter(response.headers?.get?.("retry-after") ?? null),
        retryable,
      };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return { ok: false, kind: "json", message: "response body was not JSON" };
    }
    const content = extractContent(payload);
    let parsed: unknown;
    try {
      parsed = parseJsonLoose(content);
    } catch {
      return { ok: false, kind: "json", message: "invalid JSON in model output" };
    }

    if (validate) {
      try {
        validate(parsed);
      } catch (error) {
        return {
          ok: false,
          kind: "schema",
          message: error instanceof Error ? error.message : "invalid schema",
        };
      }
    }

    return { ok: true, data: parsed };
  } catch (error) {
    const message =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
        ? `timeout after ${timeoutMs}ms`
        : error instanceof Error
          ? error.message
          : "unknown error";
    return { ok: false, kind: "error", message };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Capped exponential backoff with jitter (or the server's Retry-After). */
function backoffDelay(attempt: number, retryAfterMs?: number): number {
  if (retryAfterMs !== undefined) {
    return Math.min(MAX_BACKOFF_MS, Math.max(0, retryAfterMs));
  }
  const base = 300 * 2 ** attempt;
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(MAX_BACKOFF_MS, base + jitter);
}

export async function chatJson(
  system: string,
  user: string,
  options: ChatJsonOptions = {},
): Promise<ChatJsonResult> {
  const providers = llmConfigs();
  if (!providers.length) throw new LlmError("AI is not configured.");

  const started = Date.now();
  const tried: string[] = [];
  const failures: LlmFailure[] = [];
  const finalByProvider: string[] = [];

  /** Remaining chain budget; sleeps never eat past it. */
  const remainingBudget = () => TOTAL_BUDGET_MS - (Date.now() - started);

  for (const provider of providers) {
    if (remainingBudget() <= 0) break;
    tried.push(provider.name);

    const record = (failure: Omit<LlmFailure, "provider">) => {
      failures.push({ provider: provider.name, ...failure });
    };

    // Up to 3 attempts per provider:
    // - soft failures (invalid JSON / schema) retry once (2 attempts),
    // - retryable HTTP statuses (429/503/5xx) retry with backoff (3 attempts),
    // - non-retryable HTTP / network / timeout failures move on immediately.
    let providerFailed = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const remainingAttempt = remainingBudget();
      if (remainingAttempt <= 0) {
        providerFailed = true;
        break;
      }
      const timeoutMs = Math.min(PER_ATTEMPT_MS, remainingAttempt);
      const result = await callProvider(provider, system, user, timeoutMs, options.validate);

      if (result.ok) {
        return {
          data: result.data,
          provider: provider.name,
          fallbacks: tried.slice(0, -1),
          failures,
          ms: Date.now() - started,
        };
      }

      record({ kind: result.kind, message: result.message });

      const isHttp = result.kind === "http";
      const canRetryHttp = isHttp && result.retryable === true && attempt < 2;
      const canRetrySoft = !isHttp && result.kind !== "error" && attempt < 1;
      if (!canRetryHttp && !canRetrySoft) {
        providerFailed = true;
        break;
      }

      // A server asking us to wait longer than our cap is effectively a hard
      // "come back later" — don't burn the chain budget, roll to the next provider.
      if (canRetryHttp && result.retryAfterMs !== undefined && result.retryAfterMs > MAX_BACKOFF_MS) {
        providerFailed = true;
        break;
      }

      const waitMs = backoffDelay(attempt, canRetryHttp ? result.retryAfterMs : undefined);
      if (waitMs >= remainingBudget()) {
        providerFailed = true;
        break;
      }
      await sleep(waitMs);
    }

    if (providerFailed) {
      const last = [...failures].reverse().find((failure) => failure.provider === provider.name);
      if (last) finalByProvider.push(`${provider.name}: ${last.message}`);
    }
  }

  throw new LlmError(
    `AI failed on all providers${finalByProvider.length ? ` (${finalByProvider.join("; ")})` : ""}.`,
    failures,
  );
}
