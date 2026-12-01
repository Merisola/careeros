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
};

// Priority order: Groq (fast) → Gemini (quality) → OpenRouter (variety).
const PROVIDER_DEFS: ProviderDef[] = [
  {
    name: "groq",
    keyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    baseEnv: "GROQ_BASE_URL",
    defaultBase: "https://api.groq.com/openai/v1",
    defaultModel: "openai/gpt-oss-20b",
  },
  {
    name: "gemini",
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    baseEnv: "GEMINI_BASE_URL",
    defaultBase: "https://generativelanguage.googleapis.com/v1beta/openai/",
    defaultModel: "gemini-3.8-flash",
  },
  {
    name: "openrouter",
    keyEnv: "OPENROUTER_API_KEY",
    modelEnv: "OPENROUTER_MODEL",
    baseEnv: "OPENROUTER_BASE_URL",
    defaultBase: "https://openrouter.ai/api/v1",
    defaultModel: "google/gemma-4-26b-a4b-it:free",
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
    providers.push({
      name: def.name,
      apiKey,
      base: (process.env[def.baseEnv] || def.defaultBase).replace(/\/+$/, ""),
      model: process.env[def.modelEnv] || def.defaultModel,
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
        max_tokens: 16_384,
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
