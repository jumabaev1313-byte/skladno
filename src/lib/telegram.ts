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

// Отправка без grammY: работает и из бота, и из веб-действий Next.js.
export async function sendTelegram(chatId: string | null | undefined, text: string) {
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
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ownerChatIds(companyId: string) {
  const owners = await prisma.user.findMany({
    where: { companyId, role: "owner", telegramId: { not: null } },
    select: { id: true, telegramId: true },
  });
  return owners;
}
