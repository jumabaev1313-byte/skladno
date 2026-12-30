import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma } from "../src/lib/db";
import { addMovement, AppError, DuplicateOperationError, cancelMovement } from "../src/lib/movements";
import { startOfLocalDay } from "../src/lib/time";

let cid = "", uid = "", pid = "", otherPid = "", otherOrder = "", myOrder = "";
const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;
const mv = (type: "IN" | "OUT", quantity: number, extra: object = {}) => addMovement({ companyId: cid, userId: uid, productId: pid, type, quantity, ...extra });

// Неблокирующий запуск: execSync на медленном диске блокирует event loop воркера и рвёт RPC vitest.
beforeAll(async () => {
  await promisify(execFile)(
    process.execPath,
    ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", "--force-reset"],
    { env: { ...process.env, DATABASE_URL: "file:./test.db" }, windowsHide: true },
  );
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

describe("защита от дублей (operationId)", () => {
  it("повтор того же ключа с теми же параметрами не меняет остаток и не дублирует запись", async () => {
    const key = "web-receipt-1";
    await mv("IN", 5, { operationId: key });
    await expect(mv("IN", 5, { operationId: key })).rejects.toThrow(DuplicateOperationError);
    expect(await prisma.movement.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await qty()).toBe(15);
  });

  it("тот же ключ с другими параметрами — явная ошибка, а не старая запись", async () => {
    const key = "web-issue-1";
    await mv("OUT", 2, { operationId: key });
    for (const extra of [
      { quantity: 3 },
      { type: "IN" as const },
      { orderId: myOrder },
    ]) {
      await expect(mv("OUT", 2, { operationId: key, ...extra })).rejects.toThrow(/ключ операции уже использован/);
    }
    expect(await prisma.movement.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await qty()).toBe(8);
  });

  it("параллельные запросы с одним ключом создают ровно одну запись", async () => {
    const key = "race-operation-1";
    const res = await Promise.allSettled([
      mv("IN", 5, { operationId: key }),
      mv("IN", 5, { operationId: key }),
      mv("IN", 5, { operationId: key }),
    ]);
    expect(res.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await prisma.movement.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await qty()).toBe(15);
  });

  it("одинаковые ключи в разных компаниях не конфликтуют", async () => {
    const key = "shared-key";
    await mv("IN", 1, { operationId: key });
    const foreign = await prisma.company.findFirstOrThrow({ where: { name: "B" } });
    const foreignUser = await prisma.user.create({
      data: { companyId: foreign.id, name: "v", phone: "2", passwordHash: "x" },
    });
    await addMovement({
      companyId: foreign.id,
      userId: foreignUser.id,
      productId: otherPid,
      type: "IN",
      quantity: 2,
      operationId: key,
    });
    expect(await prisma.movement.count({ where: { operationId: key } })).toBe(2);
    expect(await qty()).toBe(11);
  });

  it("записи без ключа (старые данные) создаются как раньше", async () => {
    await mv("IN", 1);
    await mv("IN", 2);
    expect(await prisma.movement.count({ where: { companyId: cid, operationId: null } })).toBe(3);
    expect(await qty()).toBe(13);
  });
});

describe("отмена движений", () => {
  it("сотрудник отменяет свою операцию за сегодня", async () => {
    const worker = await prisma.user.create({
      data: { companyId: cid, name: "w2", phone: "4", passwordHash: "x", role: "warehouse" },
    });
    const own = await mv("IN", 2, { userId: worker.id });
    const reversal = await cancelMovement({
      companyId: cid,
      userId: worker.id,
      userRole: "warehouse",
      movementId: own.id,
      todayStart: startOfLocalDay(new Date()),
    });
    expect(reversal).toMatchObject({ kind: "reversal", reversalOfId: own.id, type: "OUT", quantity: 2 });
    expect(await prisma.movement.count({ where: { reversalOfId: own.id } })).toBe(1);
    expect(await qty()).toBe(10);
  });
});
