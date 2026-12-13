import { randomBytes } from "node:crypto";
import { prisma } from "./db";

const BIND_TTL_MS = 15 * 60_000;

export type LinkedUser = NonNullable<Awaited<ReturnType<typeof activeUser>>>;

// Все Telegram-аккаунты, привязанные к этому Telegram ID.
export function linksForTelegram(telegramId: string) {
  return prisma.telegramLink.findMany({
    where: { telegramId },
    include: { user: { include: { company: true } } },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
  });
}

// Аккаунт сотрудника, под которым сейчас работает Telegram.
export async function activeUser(telegramId: string | number) {
  const link = await prisma.telegramLink.findFirst({
    where: { telegramId: String(telegramId), isActive: true },
    include: { user: { include: { company: true } } },
  });
  return link?.user ?? null;
}

// Включает аккаунт и выключает остальные привязки этого Telegram в одной транзакции.
export async function activateLink(telegramId: string | number, userId: string) {
  const id = String(telegramId);
  return prisma.$transaction(async (tx) => {
    await tx.telegramLink.updateMany({ where: { telegramId: id }, data: { isActive: false } });
    await tx.telegramLink.upsert({
      where: { telegramId_userId: { telegramId: id, userId } },
      create: { telegramId: id, userId, isActive: true },
      update: { isActive: true },
    });
    return tx.user.findUnique({ where: { id: userId }, include: { company: true } });
  });
}

export async function unlinkActive(telegramId: string | number) {
  const id = String(telegramId);
  return prisma.$transaction(async (tx) => {
    const active = await tx.telegramLink.findFirst({ where: { telegramId: id, isActive: true } });
    if (active) await tx.telegramLink.delete({ where: { id: active.id } });
    const rest = await tx.telegramLink.findMany({ where: { telegramId: id } });
    return rest.length;
  });
}

export async function unlinkTelegramForUser(userId: string) {
  return prisma.telegramLink.deleteMany({ where: { userId } });
}

export async function unlinkOneLink(linkId: string, userId: string) {
  return prisma.telegramLink.deleteMany({ where: { id: linkId, userId } });
}

// Код привязки для уже существующего аккаунта (страница «Настройки»).
export async function createBindCode(userId: string) {
  const code = randomBytes(4).toString("hex");
  const expiresAt = new Date(Date.now() + BIND_TTL_MS);
  await prisma.telegramBindCode.upsert({
    where: { userId },
    create: { userId, code, expiresAt },
    update: { code, expiresAt },
  });
  return { code, expiresAt };
}

// Забирает код: он удаляется, поэтому повторно использовать нельзя.
export async function consumeBindCode(code: string) {
  const row = await prisma.telegramBindCode.findUnique({
    where: { code },
    include: { user: { include: { company: true } } },
  });
  if (!row) return null;
  if (row.expiresAt < new Date()) {
    await prisma.telegramBindCode.deleteMany({ where: { id: row.id } });
    return null;
  }
  const claimed = await prisma.telegramBindCode.deleteMany({ where: { id: row.id } });
  return claimed.count === 1 ? row.user : null;
}
