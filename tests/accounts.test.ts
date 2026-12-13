import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { activateLink, activeUser, linksForTelegram } from "../src/lib/telegram-links";
import { addMovement, AppError } from "../src/lib/movements";

const TG = "700000001";

let companyA = "";
let companyB = "";
let userA = "";
let userB = "";
let productA = "";
let productB = "";

const stockOf = async (productId: string) =>
  (await prisma.stock.findUnique({ where: { productId } }))?.quantity ?? 0;

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const model of [prisma.movement, prisma.stock, prisma.product, prisma.telegramLink, prisma.user, prisma.company]) {
    await (model as any).deleteMany();
  }

  const a = await prisma.company.create({
    data: {
      name: "Компания А",
      users: { create: { name: "Анна", phone: "1", role: "owner", telegramId: TG } },
      products: { create: { name: "Товар А", minStock: 2 } },
    },
    include: { users: true, products: true },
  });
  const b = await prisma.company.create({
    data: {
      name: "Компания Б",
      users: { create: { name: "Борис", phone: "2", role: "warehouse", telegramId: "700000002" } },
      products: { create: { name: "Товар Б", minStock: 2 } },
    },
    include: { users: true, products: true },
  });

  companyA = a.id;
  companyB = b.id;
  userA = a.users[0].id;
  userB = b.users[0].id;
  productA = a.products[0].id;
  productB = b.products[0].id;
});

describe("переключение Telegram-аккаунтов", () => {
  it("один Telegram может иметь два аккаунта в разных компаниях, активен ровно один", async () => {
    await activateLink(TG, userA);
    await activateLink(TG, userB);

    const links = await linksForTelegram(TG);
    expect(links).toHaveLength(2);
    expect(links.filter((l) => l.isActive)).toHaveLength(1);
    expect((await activeUser(TG))?.id).toBe(userB);
    expect((await activeUser(TG))?.companyId).toBe(companyB);
  });

  it("движение после переключения попадает в компанию активного аккаунта", async () => {
    await activateLink(TG, userA);
    await addMovement({ companyId: companyA, userId: userA, productId: productA, type: "IN", quantity: 10, source: "bot" });

    await activateLink(TG, userB);
    const current = await activeUser(TG);
    expect(current?.id).toBe(userB);
    await addMovement({
      companyId: current!.companyId,
      userId: current!.id,
      productId: productB,
      type: "IN",
      quantity: 10,
      source: "bot",
    });
    await addMovement({
      companyId: current!.companyId,
      userId: current!.id,
      productId: productB,
      type: "OUT",
      quantity: 4,
      source: "bot",
    });

    expect(await stockOf(productA)).toBe(10);
    expect(await stockOf(productB)).toBe(6);
    const companyAMoves = await prisma.movement.findMany({ where: { companyId: companyA } });
    const companyBMoves = await prisma.movement.findMany({ where: { companyId: companyB } });
    expect(companyAMoves).toHaveLength(1);
    expect(companyBMoves).toHaveLength(2);
    expect(companyBMoves.every((m) => m.userId === userB && m.source === "bot")).toBe(true);
  });

  it("через бота нельзя списать больше остатка", async () => {
    await activateLink(TG, userA);
    await addMovement({ companyId: companyA, userId: userA, productId: productA, type: "IN", quantity: 3 });
    await expect(
      addMovement({ companyId: companyA, userId: userA, productId: productA, type: "OUT", quantity: 4, source: "bot" }),
    ).rejects.toThrow(AppError);
    expect(await stockOf(productA)).toBe(3);
  });

  it("товар другой компании недоступен активному аккаунту", async () => {
    await activateLink(TG, userB);
    const current = await activeUser(TG);
    await expect(
      addMovement({
        companyId: current!.companyId,
        userId: current!.id,
        productId: productA,
        type: "IN",
        quantity: 1,
        source: "bot",
      }),
    ).rejects.toThrow(AppError);
  });
});
