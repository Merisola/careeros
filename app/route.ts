import { NextRequest } from "next/server";
import { CAREER_BRAIN_HTML } from "@/lib/career-brain-html";

export const dynamic = "force-dynamic";

/**
 * Serves the Career Brain single-file UI verbatim, with the API token and the
 * request origin injected server-side. The browser UI is gated by the signed
 * session cookie (middleware); exposing API_TOKEN here lets the vanilla JS
 * talk to /api/* without the user pasting anything.
 *
 * The HTML is bundled at build time (see scripts/generate-html.ts), so it works
 * on Vercel where a runtime fs.readFileSync would not find the file.
 */
export function GET(req: NextRequest) {
  const host = req.headers.get("host") ?? "";
  const proto =
    req.headers.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const origin = `${proto}://${host}`;

  const config = JSON.stringify({
    token: process.env.API_TOKEN ?? "",
    origin,
  });

  return new Response(CAREER_BRAIN_HTML.replace("__CB_CONFIG__", config), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
