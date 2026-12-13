import fs from "node:fs";
import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { usesPostgres, writePostgresSchema } from "./prisma-schema.mjs";

// Переносит старые привязки Telegram в новую таблицу аккаунтов TelegramLink.
// Старые коды привязки (жили 15 минут) удаляются — они больше не нужны.
// Запуск: node --env-file=.env scripts/migrate-telegram-links.mjs
// Neon:   node scripts/migrate-telegram-links.mjs --neon

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
}

const neon = process.argv.includes("--neon");
loadEnv(neon ? ".env.neon" : ".env");

if (!process.env.DATABASE_URL) {
  console.error("Не задан DATABASE_URL");
  process.exit(1);
}
if (neon && !usesPostgres()) {
  console.error("Для --neon нужен DATABASE_URL от Neon в .env.neon");
  process.exit(1);
}

const prisma = new PrismaClient();

// 1. До обновления схемы запоминаем реальные привязки пользователей.
//    Читаем только User — эта таблица не меняется.
const users = await prisma.user.findMany({
  where: { telegramId: { not: null } },
  select: { id: true, name: true, telegramId: true },
  orderBy: { name: "asc" },
});
const pairs = users.filter((u) => u.telegramId);

// 2. Считаем старые коды привязки. На чистой базе таблицы может не быть.
//    Старая таблица содержит колонку code — именно её и удаляем перед сменой схемы.
let oldCodes = 0;
let oldTable = false;
try {
  const rows = await prisma.$queryRawUnsafe('SELECT COUNT(*) AS c FROM "TelegramLink"');
  oldCodes = Number(rows[0]?.c ?? 0);
  try {
    await prisma.$queryRawUnsafe('SELECT "code" FROM "TelegramLink" LIMIT 1');
    oldTable = true;
  } catch {
    oldTable = false;
  }
} catch {
  oldCodes = 0;
}

// Старые коды одноразовые (15 минут) — их можно удалить.
if (oldTable && oldCodes > 0) {
  await prisma.$executeRawUnsafe('DELETE FROM "TelegramLink"');
  console.log(`Удаляю старые коды привязки: ${oldCodes}`);
}

await prisma.$disconnect();

console.log(`Пользователей с telegramId: ${pairs.length}`);
console.log(`Старых кодов привязки в TelegramLink: ${oldCodes}`);

// 3. Обновляем схему. Старые коды и колонки удаляются.
const schemaFlag = usesPostgres() ? `--schema "${writePostgresSchema()}"` : "";
console.log("Обновляю схему базы…");
execSync(`npx prisma db push ${schemaFlag} --accept-data-loss --skip-generate`, {
  stdio: "inherit",
  env: process.env,
});

// 4. Переносим реальные привязки. Повторный запуск ничего не дублирует.
const db = new PrismaClient();
for (const user of pairs) {
  await db.telegramLink.upsert({
    where: { telegramId_userId: { telegramId: user.telegramId, userId: user.id } },
    create: { telegramId: user.telegramId, userId: user.id, isActive: true },
    update: { isActive: true },
  });
}

// 5. Сверка: у каждого пользователя с telegramId должна быть активная привязка.
const links = await db.telegramLink.findMany({
  select: { telegramId: true, userId: true, isActive: true },
});
const active = links.filter((l) => l.isActive);
const activeKeys = new Set(active.map((l) => `${l.telegramId}|${l.userId}`));
const missing = pairs.filter((u) => !activeKeys.has(`${u.telegramId}|${u.id}`));
await db.$disconnect();

console.log("");
console.log("Сверка Telegram-привязок:");
console.log(`  пользователей с telegramId: ${pairs.length}`);
console.log(`  активных записей TelegramLink: ${active.length}`);
console.log(`  совпало: ${pairs.length - missing.length}`);
console.log(`  старых кодов удалено: ${oldCodes}`);
for (const user of pairs) {
  const ok = activeKeys.has(`${user.telegramId}|${user.id}`) ? "ok" : "НЕТ";
  console.log(`  ${ok} · ${user.name} · Telegram ${user.telegramId}`);
}
if (missing.length > 0) {
  console.error("\nСверка не сошлась. Не удаляйте User.telegramId.");
  process.exit(1);
}
console.log("\nГотово: все реальные привязки перенесены.");
