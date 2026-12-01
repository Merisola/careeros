/**
 * OpenAI-compatible chat helper shared by kit tailoring and the optional
 * skill-adjacency fallback. Supports a priority-ordered fallback chain across
 * free providers so a single provider's rate limit, timeout, or malformed
 * response never kills a request — it rolls to the next provider.
 */

export class LlmError extends Error {}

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
  ms: number;
};

/**
 * Snappy per-attempt timeout and a shared budget for the whole fallback chain.
 * Worst case is ~TOTAL_BUDGET_MS no matter how many providers are configured,
 * so interactive calls don't leave a user staring at a spinner for a minute.
 */
const PER_ATTEMPT_MS = 15_000;
const TOTAL_BUDGET_MS = 35_000;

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
  | { ok: false; kind: "http" | "json" | "schema" | "error"; message: string };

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
      return { ok: false, kind: "http", message: `HTTP ${response.status}` };
    }

    const content = extractContent(await response.json());
    let parsed: unknown;
    try {
      parsed = parseJsonLoose(content);
    } catch {
      return { ok: false, kind: "json", message: "invalid JSON" };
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
      error instanceof Error && error.name === "TimeoutError"
        ? "timeout"
        : error instanceof Error
          ? error.message
          : "unknown error";
    return { ok: false, kind: "error", message };
  }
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
  const errors: string[] = [];

  for (const provider of providers) {
    const remaining = TOTAL_BUDGET_MS - (Date.now() - started);
    if (remaining <= 0) break;
    tried.push(provider.name);

    // Retry soft failures (invalid JSON / schema) once on the same provider;
    // the reasoning models flake intermittently but usually recover.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remainingAttempt = TOTAL_BUDGET_MS - (Date.now() - started);
      if (remainingAttempt <= 0) break;
      const timeoutMs = Math.min(PER_ATTEMPT_MS, remainingAttempt);

      const result = await callProvider(provider, system, user, timeoutMs, options.validate);

      if (result.ok) {
        return {
          data: result.data,
          provider: provider.name,
          fallbacks: tried.slice(0, -1),
          ms: Date.now() - started,
        };
      }

      if (result.kind === "http" || result.kind === "error") {
        errors.push(`${provider.name}: ${result.message}`);
        break; // hard failure — move to the next provider
      }

      // soft failure (json / schema): retry once, then move on
      if (attempt === 1) errors.push(`${provider.name}: ${result.message}`);
    }
  }

  throw new LlmError(
    `AI failed on all providers${errors.length ? ` (${errors.join("; ")})` : ""}.`,
  );
}
