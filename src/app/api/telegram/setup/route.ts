import { bot, botCommands } from "../../../../../bot/app";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization");
  const key = new URL(req.url).searchParams.get("key");
  return header === `Bearer ${secret}` || key === secret;
}

function publicBaseUrl(req: Request) {
  const explicit = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel.replace(/\/+$/, "")}`;
  return new URL(req.url).origin;
}

// Одноразовая настройка после деплоя: регистрирует вебхук и меню команд.
// Открывается с секретом: /api/telegram/setup?key=CRON_SECRET
export async function GET(req: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return Response.json({ ok: false, error: "TELEGRAM_BOT_TOKEN is not set" }, { status: 500 });
  }
  if (!authorized(req)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const webhookUrl = `${publicBaseUrl(req)}/api/telegram`;
  await bot.api.setWebhook(webhookUrl, {
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET || undefined,
    drop_pending_updates: true,
    allowed_updates: ["message", "callback_query"],
  });
  await bot.api.setMyCommands(botCommands);
  const info = await bot.api.getWebhookInfo();

  return Response.json({ ok: true, webhookUrl, info });
}
