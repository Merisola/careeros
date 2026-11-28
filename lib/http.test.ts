import { describe, expect, it } from "vitest";
import { readJsonBody } from "./http";

function requestWith(body: string, headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers,
    body,
  });
}

describe("readJsonBody", () => {
  it("parses JSON and reports bytes", async () => {
    const result = await readJsonBody(requestWith('{"ok":true}'));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({ ok: true });
      expect(result.bytes).toBe(11);
    }
  });

  it("rejects invalid JSON", async () => {
    const result = await readJsonBody(requestWith("{nope"));
    expect(result).toMatchObject({ ok: false, status: 400 });
  });

  it("rejects an oversized Content-Length before reading", async () => {
    const result = await readJsonBody(
      requestWith("{}", { "content-length": String(2_000_000) }),
      1_000,
    );
    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("caps a stream even when Content-Length is missing", async () => {
    const big = JSON.stringify({ text: "x".repeat(5_000) });
    const result = await readJsonBody(requestWith(big), 1_000);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });
});
