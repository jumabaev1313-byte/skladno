import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { addMovement, AppError } from "../src/lib/movements";

let cid = "", uid = "", pid = "", otherPid = "", otherOrder = "", myOrder = "";
const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;
const mv = (type: "IN" | "OUT", quantity: number, extra: object = {}) => addMovement({ companyId: cid, userId: uid, productId: pid, type, quantity, ...extra });

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --force-reset", { env: { ...process.env, DATABASE_URL: "file:./test.db" }, stdio: "pipe" });
});

beforeEach(async () => {
  for (const m of [prisma.movement, prisma.stock, prisma.order, prisma.product, prisma.user, prisma.company]) await (m as any).deleteMany();
  const a = await prisma.company.create({ data: { name: "A", users: { create: { name: "u", phone: "1", passwordHash: "x" } }, products: { create: { name: "Профиль" } }, orders: { create: { number: "1", clientName: "К" } } }, include: { users: true, products: true, orders: true } });
  const b = await prisma.company.create({ data: { name: "B", products: { create: { name: "Чужой" } }, orders: { create: { number: "9", clientName: "Ч" } } }, include: { products: true, orders: true } });
  cid = a.id; uid = a.users[0].id; pid = a.products[0].id; myOrder = a.orders[0].id; otherPid = b.products[0].id; otherOrder = b.orders[0].id;
  await mv("IN", 10);
});

describe("склад не уходит в минус", () => {
  it("расход больше остатка отклоняется, остаток не меняется", async () => {
    await expect(mv("OUT", 11)).rejects.toThrow(AppError);
    expect(await qty()).toBe(10);
  });
  it("можно списать ровно весь остаток", async () => { await mv("OUT", 10); expect(await qty()).toBe(0); });
  it("ноль, минус и дробные числа отклоняются", async () => {
    for (const bad of [0, -5, 1.5, NaN]) await expect(mv("IN", bad)).rejects.toThrow(AppError);
    expect(await qty()).toBe(10);
  });
  it("одновременные списания не дают уйти в минус", async () => {
    const res = await Promise.allSettled([1, 2, 3, 4, 5].map(() => mv("OUT", 3)));
    const ok = res.filter((r) => r.status === "fulfilled").length;
    expect(await qty()).toBe(10 - 3 * ok);
    expect(await qty()).toBeGreaterThanOrEqual(0);
  });
  it("расход записывается в журнал с заказом", async () => {
    await mv("OUT", 2, { orderId: myOrder });
    expect(await prisma.movement.count({ where: { type: "OUT", orderId: myOrder, quantity: 2 } })).toBe(1);
  });
  it("чужой товар и чужой заказ отклоняются", async () => {
    await expect(addMovement({ companyId: cid, userId: uid, productId: otherPid, type: "IN", quantity: 1 })).rejects.toThrow(AppError);
    await expect(mv("OUT", 1, { orderId: otherOrder })).rejects.toThrow(AppError);
    expect(await qty()).toBe(10);
  });
});
