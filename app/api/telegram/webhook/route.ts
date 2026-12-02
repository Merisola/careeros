import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  ingestJobText,
  isAllowedChat,
  sendTelegramMessage,
  sitesListText,
  verifyWebhookSecret,
} from "@/lib/telegram";

export const dynamic = "force-dynamic";

type TelegramUpdate = {
  message?: {
    chat?: { id?: number };
    from?: { id?: number };
    text?: string;
    caption?: string;
  };
};

/**
 * Telegram webhook. Auth is the bot API secret-token header + an owner-only
 * chat gate (never the session cookie). Replies are sent via sendMessage so we
 * can return 200 to Telegram promptly.
 */
export async function POST(req: NextRequest) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return NextResponse.json({ ok: true }); // bot not configured — no-op
  }
  if (!verifyWebhookSecret(req)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const update = (await req.json().catch(() => null)) as TelegramUpdate | null;
  const message = update?.message;
  if (!message?.chat?.id) return NextResponse.json({ ok: true });

  const chatId = message.chat.id;
  if (!isAllowedChat(chatId, message.from?.id)) {
    return NextResponse.json({ ok: true });
  }

  const limit = checkRateLimit(`telegram:${chatId}`, 30, 60_000);
  if (!limit.allowed) {
    await sendTelegramMessage(chatId, "Slow down a moment — try again in a minute.");
    return NextResponse.json({ ok: true });
  }

  // Forwarded text messages and captions both carry their payload here.
  const text = (message.text ?? message.caption ?? "").trim();

  if (text.startsWith("/start") || text.startsWith("/help")) {
    await sendTelegramMessage(
      chatId,
      "Send me a job link or paste a job description and I'll save it to CareerOS with a fit score.\n\nCommands:\n/sites — list your saved job sites\n/help — this message",
    );
    return NextResponse.json({ ok: true });
  }

  if (text.startsWith("/sites")) {
    await sendTelegramMessage(chatId, await sitesListText());
    return NextResponse.json({ ok: true });
  }

  if (!text) return NextResponse.json({ ok: true });

  const origin = req.nextUrl.origin;

  try {
    const result = await ingestJobText(text);
    const lines = [
      result.duplicate ? `Already saved (#${result.id}).` : `Saved as #${result.id}.`,
      `${result.title} · ${result.company}`,
      result.fitScore != null ? `Fit ${Math.round(result.fitScore)}/10` : "",
      result.keywords.length ? `Matched: ${result.keywords.join(", ")}` : "",
      result.missing.length ? `Missing: ${result.missing.join(", ")}` : "",
      result.needsReview ? "Needs review — double-check title and company." : "",
    ].filter(Boolean);

    const buttons = [];
    if (result.url) buttons.push({ text: "Open posting ↗", url: result.url });
    buttons.push({ text: "Open in CareerOS", url: origin });

    await sendTelegramMessage(
      chatId,
      lines.join("\n"),
      buttons.length ? { inline_keyboard: [buttons] } : undefined,
    );
  } catch (error) {
    await sendTelegramMessage(chatId, error instanceof Error ? error.message : "Could not save that job.");
  }

  return NextResponse.json({ ok: true });
}
