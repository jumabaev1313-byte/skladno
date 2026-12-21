import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { AppError, DuplicateOperationError } from "../src/lib/movements";
import { addMovementInUnit, fromBaseQuantity, toBaseAmount, toBaseQuantity } from "../src/lib/units";

let cid = "", uid = "", pid = "";
const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;

beforeAll(() => {
  execSync("node node_modules/prisma/build/index.js db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const m of [prisma.movement, prisma.unitConversion, prisma.orderItem, prisma.reservation, prisma.stock, prisma.order, prisma.product, prisma.user, prisma.company]) {
    await (m as any).deleteMany();
  }
  const a = await prisma.company.create({
    data: {
      name: "A",
      users: { create: { name: "u", phone: "1", passwordHash: "x", role: "owner" } },
      products: { create: [{ name: "Профиль", unit: "шт.", baseUnit: "шт." }] },
    },
    include: { users: true, products: true },
  });
  cid = a.id;
  uid = a.users[0].id;
  pid = a.products[0].id;
  await prisma.unitConversion.createMany({
    data: [
      { companyId: cid, productId: pid, unit: "упаковка", factor: 10 },
      { companyId: cid, productId: pid, unit: "метр", factor: 2 },
      { companyId: cid, productId: pid, unit: "хлыст", factor: 6 },
    ],
  });
});

describe("пересчёт единиц", () => {
  it("перевод в базу — целое умножение, обратный перевод требует делимости", () => {
    expect(toBaseQuantity(3, 10)).toBe(30);
    expect(fromBaseQuantity(30, 10)).toBe(3);
    expect(() => fromBaseQuantity(31, 10)).toThrow(AppError);
    expect(() => fromBaseQuantity(31, 10)).toThrow(/дробь|не делится|butun/);
  });

  it("коэффициент берётся из таблицы, базовая единица имеет коэффициент 1", async () => {
    expect(await toBaseAmount({ companyId: cid, productId: pid, unit: "упаковка", quantity: 2 })).toMatchObject({ baseQuantity: 20, baseUnit: "шт.", factor: 10 });
    expect(await toBaseAmount({ companyId: cid, productId: pid, unit: "шт.", quantity: 7 })).toMatchObject({ baseQuantity: 7, baseUnit: "шт.", factor: 1 });
  });

  it("неизвестная единица и дробный коэффициент отклоняются с RU/UZ-сообщением", async () => {
    await expect(toBaseAmount({ companyId: cid, productId: pid, unit: "ведро", quantity: 1 })).rejects.toThrow(/коэффициент|Koeffitsiyent/);
    await expect(toBaseAmount({ companyId: cid, productId: pid, unit: "упаковка", quantity: 1.5 })).rejects.toThrow(AppError);
    expect(() => toBaseQuantity(1, 1.5)).toThrow(/цел/);
  });

  it("операция в любой единице хранит остаток только в базовой", async () => {
    await addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 2, unit: "упаковка", operationId: "unit-in-1" });
    expect(await qty()).toBe(20);
    const m = await prisma.movement.findFirstOrThrow({ where: { operationId: "unit-in-1" } });
    expect(m.quantity).toBe(20);
    expect(m.note).toContain("2 упаковка = 20 шт.");
  });

  it("двойное нажатие в выбранной единице создаёт одну запись", async () => {
    const res = await Promise.allSettled([
      addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 1, unit: "хлыст", operationId: "unit-double" }),
      addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 1, unit: "хлыст", operationId: "unit-double" }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.some((r) => r.status === "rejected" && r.reason instanceof DuplicateOperationError)).toBe(true);
    expect(await qty()).toBe(6);
  });

  it("гонка двух разных ключей не даёт минус в базовой единице", async () => {
    await addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 2, unit: "метр", operationId: "unit-seed" });
    expect(await qty()).toBe(4);
    const res = await Promise.allSettled([
      addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 1, unit: "метр", operationId: "unit-out-1" }),
      addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 1, unit: "метр", operationId: "unit-out-2" }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await qty()).toBe(0);
    await expect(addMovementInUnit({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 1, unit: "метр", operationId: "unit-out-3" })).rejects.toThrow(AppError);
    expect(await qty()).toBe(0);
  });
});
