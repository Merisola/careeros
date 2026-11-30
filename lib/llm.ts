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
const PER_ATTEMPT_MS = 10_000;
const TOTAL_BUDGET_MS = 25_000;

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
    defaultModel: "gemini-2.5-flash",
  },
  {
    name: "openrouter",
    keyEnv: "OPENROUTER_API_KEY",
    modelEnv: "OPENROUTER_MODEL",
    baseEnv: "OPENROUTER_BASE_URL",
    defaultBase: "https://openrouter.ai/api/v1",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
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
  const parsed = payload as { choices?: { message?: { content?: string } }[] };
  return parsed.choices?.[0]?.message?.content ?? "";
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
    const timeoutMs = Math.min(PER_ATTEMPT_MS, remaining);
    tried.push(provider.name);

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
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        errors.push(`${provider.name}: HTTP ${response.status}`);
        continue;
      }

      const content = extractContent(await response.json());
      const cleaned = content
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");

      let parsed: unknown;
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        errors.push(`${provider.name}: invalid JSON`);
        continue;
      }

      if (options.validate) {
        try {
          options.validate(parsed);
        } catch (error) {
          errors.push(
            `${provider.name}: ${error instanceof Error ? error.message : "invalid schema"}`,
          );
          continue;
        }
      }

      return {
        data: parsed,
        provider: provider.name,
        fallbacks: tried.slice(0, -1),
        ms: Date.now() - started,
      };
    } catch (error) {
      const message =
        error instanceof Error && error.name === "TimeoutError"
          ? "timeout"
          : error instanceof Error
            ? error.message
            : "unknown error";
      errors.push(`${provider.name}: ${message}`);
    }
  }

  throw new LlmError(
    `AI failed on all providers${errors.length ? ` (${errors.join("; ")})` : ""}.`,
  );
}
