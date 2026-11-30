import { afterEach, describe, expect, it, vi } from "vitest";
import { chatJson, llmAvailable, llmConfig, llmConfigs, LlmError } from "./llm";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function clearLlmEnv() {
  const names = [
    "GROQ_API_KEY",
    "GROQ_MODEL",
    "GROQ_BASE_URL",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "GEMINI_BASE_URL",
    "OPENROUTER_API_KEY",
    "OPENROUTER_MODEL",
    "OPENROUTER_BASE_URL",
    "LLM_API_KEY",
    "OPENAI_API_KEY",
    "LLM_BASE_URL",
    "LLM_MODEL",
    "LLM_DISABLED",
    "LLM_MODE",
  ];
  for (const name of names) vi.stubEnv(name, "");
}

describe("llmConfigs", () => {
  it("returns providers in priority order using defaults", () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-key");

    const providers = llmConfigs();
    expect(providers.map((p) => p.name)).toEqual(["groq", "gemini", "openrouter"]);
    expect(providers[0].model).toBe("openai/gpt-oss-20b");
    expect(providers[0].base).toBe("https://api.groq.com/openai/v1");
    expect(providers[1].base).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(providers[2].base).toBe("https://openrouter.ai/api/v1");
  });

  it("skips providers without a key and honors model/base overrides", () => {
    clearLlmEnv();
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    vi.stubEnv("GEMINI_MODEL", "gemini-2.5-flash-lite");

    const providers = llmConfigs();
    expect(providers).toHaveLength(1);
    expect(providers[0].name).toBe("gemini");
    expect(providers[0].model).toBe("gemini-2.5-flash-lite");
  });

  it("keeps the legacy OpenAI key as a final fallback", () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("OPENAI_API_KEY", "openai-key");

    const providers = llmConfigs();
    expect(providers.map((p) => p.name)).toEqual(["groq", "openai"]);
  });

  it("respects LLM_DISABLED and LLM_MODE=off", () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("LLM_DISABLED", "1");
    expect(llmConfigs()).toEqual([]);
    expect(llmAvailable()).toBe(false);

    vi.stubEnv("LLM_DISABLED", "");
    vi.stubEnv("LLM_MODE", "off");
    expect(llmConfig()).toBeNull();
  });
});

describe("chatJson", () => {
  it("falls through a failing provider to the next one", async () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("groq")) {
        return { ok: false, status: 429 } as Response;
      }
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '{"ok":true}' } }] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatJson("sys", "user");
    expect(result.provider).toBe("gemini");
    expect(result.fallbacks).toEqual(["groq"]);
    expect(result.data).toEqual({ ok: true });
  });

  it("rejects invalid JSON and tries the next provider", async () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("groq")) {
        return { ok: true, json: async () => ({ choices: [{ message: { content: "not json" } }] }) } as Response;
      }
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '{"ok":true}' } }] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatJson("sys", "user");
    expect(result.provider).toBe("gemini");
  });

  it("runs the schema validator as a failed-attempt signal", async () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("groq")) {
        return {
          ok: true,
          json: async () => ({ choices: [{ message: { content: '{"blocks":[]}' } }] }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '{"blocks":["x"]}' } }] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await chatJson("sys", "user", {
      validate: (data) => {
        const candidate = data as { blocks?: unknown[] };
        if (!candidate || !Array.isArray(candidate.blocks) || !candidate.blocks.length) {
          throw new Error("blocks required");
        }
      },
    });
    expect(result.provider).toBe("gemini");
  });

  it("throws when every provider fails", async () => {
    clearLlmEnv();
    vi.stubEnv("GROQ_API_KEY", "groq-key");
    vi.stubEnv("GEMINI_API_KEY", "gemini-key");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500 }) as Response),
    );

    await expect(chatJson("sys", "user")).rejects.toThrow(LlmError);
  });

  it("throws when no provider is configured", async () => {
    clearLlmEnv();
    await expect(chatJson("sys", "user")).rejects.toThrow("not configured");
  });
});
