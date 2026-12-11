import { webhookCallback } from "grammy";
import { bot } from "../../../../bot/app";

// Telegram присылает обновления сюда. На Vercel бот работает без long polling.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const handle = webhookCallback(bot, "std/http", {
  secretToken: process.env.TELEGRAM_WEBHOOK_SECRET || undefined,
  timeoutMilliseconds: 50_000,
});

export async function POST(req: Request) {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    return Response.json({ ok: false, error: "TELEGRAM_BOT_TOKEN is not set" }, { status: 500 });
  }
  try {
    return await handle(req);
  } catch (error) {
    // Ошибку (например, пользователь заблокировал бота) уже записали в лог.
    // Отвечаем 200, иначе Telegram будет присылать это обновление снова и снова.
    console.error("Не удалось обработать обновление Telegram:", error);
    return Response.json({ ok: true });
  }
}

export function GET() {
  return Response.json({ ok: true, mode: "webhook" });
}
