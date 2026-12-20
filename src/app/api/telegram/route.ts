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
  let updateType = "unknown";
  let callbackData = "";
  try {
    const clone = req.clone();
    const body = (await clone.json().catch(() => null)) as { callback_query?: { data?: string }; message?: unknown } | null;
    if (body?.callback_query) {
      updateType = "callback_query";
      callbackData = typeof body.callback_query.data === "string" ? body.callback_query.data.slice(0, 64) : "";
    } else if (body?.message) {
      updateType = "message";
    }
  } catch {
    // Игнорируем ошибки чтения диагностического тела.
  }
  try {
    return await handle(req);
  } catch (error) {
    // Ошибку (например, пользователь заблокировал бота) уже записали в лог.
    // Отвечаем 200, иначе Telegram будет присылать это обновление снова и снова.
    const message = error instanceof Error ? error.message : String(error);
    console.error("Не удалось обработать обновление Telegram:", {
      updateType,
      callbackData,
      message,
    });
    return Response.json({ ok: true });
  }
}

export function GET() {
  return Response.json({ ok: true, mode: "webhook" });
}
