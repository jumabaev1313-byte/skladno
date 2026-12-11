import fs from "node:fs";
import { execSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { writePostgresSchema } from "./prisma-schema.mjs";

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

loadEnv(".env.neon");

if (!process.env.DATABASE_URL?.startsWith("postgres")) {
  console.error("Задайте DATABASE_URL от Neon в .env.neon");
  process.exit(1);
}
if (!process.env.DATABASE_URL_UNPOOLED) {
  console.error("Задайте DATABASE_URL_UNPOOLED от Neon в .env.neon");
  process.exit(1);
}
if (!fs.existsSync("prisma/dev.db")) {
  console.error("Не найден prisma/dev.db");
  process.exit(1);
}

console.log("Генерирую PostgreSQL-клиент Prisma…");
execSync(`npx prisma generate --schema "${writePostgresSchema()}"`, { stdio: "inherit" });

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const db = new DatabaseSync("prisma/dev.db", { readOnly: true });

const rows = (table) => db.prepare(`SELECT * FROM "${table}"`).all();
const date = (value) => (value == null ? null : new Date(Number(value)));
const bool = (value) => Boolean(value);
const num = (value) => Number(value);

const companies = rows("Company").map((r) => ({
  id: r.id,
  name: r.name,
  language: r.language,
  morningReport: bool(r.morningReport),
  reportTime: r.reportTime,
  lastReportAt: date(r.lastReportAt),
}));

const users = rows("User").map((r) => ({
  id: r.id,
  companyId: r.companyId,
  name: r.name,
  phone: r.phone ?? null,
  passwordHash: r.passwordHash ?? null,
  telegramId: r.telegramId ?? null,
  role: r.role,
}));

const products = rows("Product").map((r) => ({
  id: r.id,
  companyId: r.companyId,
  name: r.name,
  code: r.code ?? null,
  category: r.category ?? null,
  unit: r.unit,
  minStock: num(r.minStock),
  isArchived: bool(r.isArchived),
}));

const stocks = rows("Stock").map((r) => ({
  productId: r.productId,
  quantity: num(r.quantity),
}));

const orders = rows("Order").map((r) => ({
  id: r.id,
  companyId: r.companyId,
  number: r.number,
  clientName: r.clientName,
  dueDate: date(r.dueDate),
  status: r.status,
  createdAt: date(r.createdAt),
}));

const movements = rows("Movement").map((r) => ({
  id: r.id,
  companyId: r.companyId,
  productId: r.productId,
  type: r.type,
  quantity: num(r.quantity),
  userId: r.userId,
  orderId: r.orderId ?? null,
  note: r.note ?? null,
  createdAt: date(r.createdAt),
}));

const invitations = rows("Invitation").map((r) => ({
  id: r.id,
  companyId: r.companyId,
  name: r.name,
  role: r.role,
  code: r.code,
  usedAt: date(r.usedAt),
  expiresAt: date(r.expiresAt),
}));

const links = rows("TelegramLink").map((r) => ({
  id: r.id,
  userId: r.userId,
  code: r.code,
  expiresAt: date(r.expiresAt),
}));

const states = rows("TelegramState").map((r) => ({
  telegramId: r.telegramId,
  data: r.data,
  updatedAt: date(r.updatedAt),
}));

console.log(
  `Переношу: компаний ${companies.length}, пользователей ${users.length}, товаров ${products.length}, движений ${movements.length}.`,
);

await prisma.$transaction(
  async (tx) => {
    await tx.telegramState.deleteMany();
    await tx.telegramLink.deleteMany();
    await tx.movement.deleteMany();
    await tx.stock.deleteMany();
    await tx.invitation.deleteMany();
    await tx.order.deleteMany();
    await tx.product.deleteMany();
    await tx.user.deleteMany();
    await tx.company.deleteMany();

    if (companies.length) await tx.company.createMany({ data: companies });
    if (users.length) await tx.user.createMany({ data: users });
    if (products.length) await tx.product.createMany({ data: products });
    if (stocks.length) await tx.stock.createMany({ data: stocks });
    if (orders.length) await tx.order.createMany({ data: orders });
    if (movements.length) await tx.movement.createMany({ data: movements });
    if (invitations.length) await tx.invitation.createMany({ data: invitations });
    if (links.length) await tx.telegramLink.createMany({ data: links });
    if (states.length) await tx.telegramState.createMany({ data: states });
  },
  { timeout: 120_000 },
);

db.close();
await prisma.$disconnect();
console.log("Готово: данные перенесены в Neon.");

console.log("Перегенерирую локальный SQLite-клиент…");
execSync("npx prisma generate", { stdio: "inherit" });
