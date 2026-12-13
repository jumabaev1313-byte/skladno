import { prisma } from "./db";

export function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN ?? "";
}

export function botUrl() {
  const url = process.env.NEXT_PUBLIC_BOT_URL ?? "";
  return url.startsWith("http") ? url : "";
}

export function botDeepLink(code: string) {
  const url = botUrl();
  return url ? `${url}?start=${encodeURIComponent(code)}` : "";
}

// Публичный адрес приложения: нужен для ссылок входа и кнопок в отчётах.
export function appUrl() {
  const explicit = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel.replace(/\/+$/, "")}`;
  const domain = (process.env.DOMAIN || "").trim();
  if (domain) return domain.startsWith("http") ? domain.replace(/\/+$/, "") : `https://${domain}`;
  return process.env.NODE_ENV === "production" ? "" : "http://localhost:3000";
}

export type TelegramButton = { text: string; url: string };

// Отправка без grammY: работает и из бота, и из веб-действий Next.js.
export async function sendTelegram(
  chatId: string | null | undefined,
  text: string,
  buttons?: TelegramButton[][],
) {
  const token = botToken();
  if (!token || !chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 4096),
        disable_web_page_preview: true,
        ...(buttons && buttons.length
          ? { reply_markup: { inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, url: b.url }))) } }
          : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// CSV отправляем файлом: так отчёт открывается в Excel одним нажатием.
export async function sendTelegramDocument(
  chatId: string | null | undefined,
  filename: string,
  content: string,
  caption?: string,
) {
  const token = botToken();
  if (!token || !chatId) return false;
  try {
    const form = new FormData();
    form.set("chat_id", chatId);
    if (caption) form.set("caption", caption.slice(0, 1024));
    form.set("document", new Blob([content], { type: "text/csv;charset=utf-8" }), filename);
    const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Активные Telegram-аккаунты владельцев компании.
export async function ownerChatIds(companyId: string) {
  const links = await prisma.telegramLink.findMany({
    where: { isActive: true, user: { companyId, role: "owner" } },
    select: { telegramId: true, userId: true },
  });
  return links.map((link) => ({ id: link.userId, telegramId: link.telegramId }));
}
