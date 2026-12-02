import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

/**
 * Registers (or removes) the Telegram webhook.
 *
 *   npm run telegram:setup -- https://your-app.vercel.app
 *   npm run telegram:setup -- unset
 */
async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error("Set TELEGRAM_BOT_TOKEN in .env first.");
    process.exit(1);
  }

  const arg = (process.argv[2] ?? "").trim();

  if (arg === "unset") {
    const res = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`);
    console.log(await res.json());
    return;
  }

  const base = arg.replace(/\/+$/, "");
  if (!/^https:\/\/.+/i.test(base)) {
    console.error("Usage: npm run telegram:setup -- https://your-app.vercel.app");
    console.error("   or: npm run telegram:setup -- unset");
    process.exit(1);
  }

  const url = `${base}/api/telegram/webhook`;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";

  const params = new URLSearchParams({ url });
  if (secret) params.set("secret_token", secret);

  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook?${params.toString()}`);
  console.log(await res.json());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
