export type JsonReadResult =
  | { ok: true; data: unknown; bytes: number }
  | { ok: false; status: number; error: string };

/** Read a JSON body while enforcing a hard byte cap, even without Content-Length. */
export async function readJsonBody(
  req: Request,
  maxBytes = 512_000,
): Promise<JsonReadResult> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large" };
  }

  if (!req.body) return { ok: false, status: 400, error: "Missing request body" };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, error: "Payload too large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "Could not read request body" };
  }

  const text = new TextDecoder().decode(
    chunks.length === 1 ? chunks[0] : Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
  );
  try {
    return { ok: true, data: JSON.parse(text), bytes: total };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON" };
  }
}
