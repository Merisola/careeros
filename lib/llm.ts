/**
 * Small OpenAI-compatible chat helper shared by kit tailoring and the optional
 * skill-adjacency fallback. Kept dependency-free so it can be used from server
 * modules without importing the tailoring engine.
 */
export class LlmError extends Error {}

export type LlmConfig = {
  apiKey: string;
  base: string;
  model: string;
};

export function llmConfig(): LlmConfig | null {
  const apiKey = process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY;
  if (!apiKey || process.env.LLM_DISABLED === "1" || process.env.LLM_MODE === "off") return null;
  return {
    apiKey,
    base: (process.env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    model: process.env.LLM_MODEL ?? "gpt-4o-mini",
  };
}

export function llmAvailable(): boolean {
  return !!llmConfig();
}

export async function chatJson(system: string, user: string): Promise<unknown> {
  const config = llmConfig();
  if (!config) throw new LlmError("AI is not configured.");

  const response = await fetch(`${config.base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(50_000),
  });

  if (!response.ok) {
    throw new LlmError(`AI request failed (${response.status}).`);
  }

  const payload = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = payload.choices?.[0]?.message?.content ?? "";
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new LlmError("AI returned invalid JSON.");
  }
}
