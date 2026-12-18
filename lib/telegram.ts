import type { NextRequest } from "next/server";
import { getProfile } from "./db";
import { extractJob } from "./extract";
import { createJobDetailed, fetchJobPage } from "./jobs";
import { resolveJobSites } from "./sites";
import { constantTimeEqualStrings } from "./tokens";

const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN ?? "";

/** Webhook secret check. Fails closed when the secret is not configured. */
export function verifyWebhookSecret(req: NextRequest): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  const header = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  return !!secret && constantTimeEqualStrings(header, secret);
}

/**
 * Owner-only gate. Matches the message chat id or the sender id against a
 * comma-separated TELEGRAM_ALLOWED_CHAT_ID. Locked by default.
 */
export function isAllowedChat(chatId: number, fromId?: number): boolean {
  const allowed = (process.env.TELEGRAM_ALLOWED_CHAT_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!allowed.length) return false;
  return allowed.some((id) => String(chatId) === id || (fromId !== undefined && String(fromId) === id));
}

export type TelegramReplyMarkup = { inline_keyboard: Array<Array<{ text: string; url: string }>> };

export async function sendTelegramMessage(
  chatId: number,
  text: string,
  replyMarkup?: TelegramReplyMarkup,
): Promise<void> {
  const token = TOKEN();
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
  } catch {
    // best-effort reply
  }
}

function firstUrl(text: string): string {
  return (text.match(/https?:\/\/\S+/) || [""])[0];
}

export type TelegramIngest = {
  id: number;
  title: string;
  company: string;
  fitScore: number | null;
  keywords: string[];
  missing: string[];
  needsReview: boolean;
  duplicate: boolean;
  url: string;
};

/**
 * The same pipeline as /api/jobs/intake, driven from a pasted text / link
 * (including forwarded messages — callers pass message.text || message.caption).
 */
export async function ingestJobText(text: string): Promise<TelegramIngest> {
  const raw = text.trim();
  const url = firstUrl(raw);
  const body = raw.replace(url, "").trim();

  let extraction;
  if (body) {
    extraction = await extractJob({ url, innerText: body });
  } else if (url) {
    const page = await fetchJobPage(url);
    if (!page) throw new Error("Could not read that link (blocked or login wall). Paste the job description instead.");
    extraction = page.extraction;
  } else {
    throw new Error("Send a job link or paste the job description.");
  }

  if (!extraction.jdText || extraction.jdText.length < 20) {
    throw new Error("The job description is too short to save.");
  }

  const { job, duplicate } = await createJobDetailed({
    url: extraction.url || url,
    title: extraction.title,
    company: extraction.company,
    jdText: extraction.jdText,
    workMode: extraction.workMode,
    salary: extraction.salary,
    contact: extraction.contact,
    deadline: extraction.deadline,
    payUsdMonth: extraction.payUsdMonth,
    tzGapHours: extraction.tzGapHours,
    hiresEthiopia: extraction.hiresEthiopia,
    contractType: extraction.contractType,
    locationCountry: extraction.locationCountry,
    locationScope: extraction.locationScope,
    offersRelocation: extraction.offersRelocation,
    needsReview: extraction.needsReview,
    source: extraction.source,
    extraction: extraction.extraction,
  });

  return {
    id: job.id,
    title: job.title,
    company: job.company,
    fitScore: job.fitScore,
    keywords: job.keywords,
    missing: job.missing,
    needsReview: job.needsReview,
    duplicate,
    url: job.url || url,
  };
}

export async function sitesListText(): Promise<string> {
  const profile = await getProfile();
  const sites = resolveJobSites(profile.jobSites, profile.jobSitesCustomized);
  if (!sites.length) return "No job sites yet.";
  return "Your job sites:\n" + sites.map((s) => `${s.title} — ${s.url}`).join("\n");
}
