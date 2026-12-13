import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { AppError } from "./movements";
import { appUrl } from "./telegram";

const TOKEN_TTL_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export type CreateLoginTokenOptions = {
  redirectTo?: string | null;
  // 0 — без ограничения (используется для отчётов).
  limitPerHour?: number;
};

// Одноразовая ссылка на 5 минут. В базе хранится только SHA-256 хэш.
export async function createLoginToken(userId: string, options: CreateLoginTokenOptions = {}) {
  const limit = options.limitPerHour ?? 5;
  if (limit > 0) {
    const since = new Date(Date.now() - HOUR_MS);
    const count = await prisma.loginToken.count({ where: { userId, createdAt: { gte: since } } });
    if (count >= limit) throw new AppError("Слишком много запросов на вход. Попробуйте позже.");
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
  await prisma.loginToken.create({
    data: {
      userId,
      tokenHash: hash(token),
      expiresAt,
      redirectTo: options.redirectTo || null,
    },
  });
  return { token, expiresAt };
}

export function loginUrl(token: string) {
  const base = appUrl();
  return base ? `${base}/login/tg?token=${encodeURIComponent(token)}` : "";
}

// Только проверка для страницы: ссылка не гасится, пока человек не нажмёт «Войти».
export async function verifyLoginToken(token: string) {
  if (!token || token.length > 200) return false;
  try {
    const row = await prisma.loginToken.findUnique({
      where: { tokenHash: hash(token) },
      select: { usedAt: true, expiresAt: true },
    });
    return Boolean(row && !row.usedAt && row.expiresAt > new Date());
  } catch {
    // Ошибка базы не должна раскрывать детали на странице входа.
    return false;
  }
}

// Атомарно гасит токен и возвращает аккаунт. Повторное использование невозможно.
export async function consumeLoginToken(token: string) {
  if (!token || token.length > 200) return null;
  const tokenHash = hash(token);
  const row = await prisma.loginToken.findUnique({ where: { tokenHash } });
  if (!row) return null;

  const now = new Date();
  if (row.usedAt || row.expiresAt <= now) {
    if (!row.usedAt) await prisma.loginToken.deleteMany({ where: { id: row.id } });
    return null;
  }

  const claimed = await prisma.loginToken.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) return null;

  const user = await prisma.user.findUnique({
    where: { id: row.userId },
    include: { company: true },
  });
  return user ? { user, redirectTo: row.redirectTo } : null;
}

export function safeRedirect(value: string | null | undefined) {
  if (!value) return "/dashboard";
  return value.startsWith("/") && !value.startsWith("//") ? value : "/dashboard";
}
