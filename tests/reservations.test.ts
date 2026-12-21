import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { addMovement, AppError } from "../src/lib/movements";
import {
  deleteReservation,
  getAvailableStock,
  getAvailableStockMap,
  releaseOrderReservations,
  upsertOrderItem,
  upsertReservation,
} from "../src/lib/reservations";

let cid = "", uid = "", pid = "", pid2 = "", orderId = "", closedOrderId = "";
let otherCid = "", otherUid = "", otherPid = "", otherOrderId = "";
const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;

beforeAll(() => {
  execSync("node node_modules/prisma/build/index.js db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const m of [
    prisma.reservation,
    prisma.movement,
    prisma.stock,
    prisma.order,
    prisma.product,
    prisma.user,
    prisma.company,
  ]) {
    await (m as any).deleteMany();
  }
  const a = await prisma.company.create({
    data: {
      name: "A",
      users: { create: { name: "u", phone: "1", passwordHash: "x" } },
      products: { create: [{ name: "Профиль" }, { name: "Стекло" }] },
      orders: { create: [{ number: "1", clientName: "К" }, { number: "2", clientName: "К2", status: "cancelled" }] },
    },
    include: { users: true, products: true, orders: true },
  });
  const b = await prisma.company.create({
    data: {
      name: "B",
      users: { create: { name: "v", phone: "2", passwordHash: "x" } },
      products: { create: { name: "Чужой" } },
      orders: { create: { number: "9", clientName: "Ч" } },
    },
    include: { users: true, products: true, orders: true },
  });
  cid = a.id;
  uid = a.users[0].id;
  pid = a.products.find((p) => p.name === "Профиль")!.id;
  pid2 = a.products.find((p) => p.name === "Стекло")!.id;
  orderId = a.orders.find((o) => o.number === "1")!.id;
  closedOrderId = a.orders.find((o) => o.number === "2")!.id;
  otherCid = b.id;
  otherUid = b.users[0].id;
  otherPid = b.products[0].id;
  otherOrderId = b.orders[0].id;
  await addMovement({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 10 });
  await addMovement({ companyId: cid, userId: uid, productId: pid2, type: "IN", quantity: 7 });
});

describe("доступный остаток", () => {
  it("без резервов равен остатку склада", async () => {
    expect(await getAvailableStock(cid, pid)).toEqual({ stock: 10, reserved: 0, available: 10 });
  });

  it("учитывает только резервы активных заказов", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 3 });
    await prisma.reservation.create({
      data: { companyId: cid, orderId: closedOrderId, productId: pid, quantity: 4 },
    });
    expect(await getAvailableStock(cid, pid)).toEqual({ stock: 10, reserved: 3, available: 7 });
  });

  it("пакетный расчёт возвращает остаток по каждому товару", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 3 });
    const map = await getAvailableStockMap(cid, [pid, pid2]);
    expect(map.get(pid)).toEqual({ stock: 10, reserved: 3, available: 7 });
    expect(map.get(pid2)).toEqual({ stock: 7, reserved: 0, available: 7 });
  });

  it("удалённый резерв освобождает остаток", async () => {
    const r = await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 3 });
    expect((await getAvailableStock(cid, pid)).available).toBe(7);
    await deleteReservation({ companyId: cid, reservationId: r.id });
    expect((await getAvailableStock(cid, pid)).available).toBe(10);
    await expect(deleteReservation({ companyId: otherCid, reservationId: r.id })).rejects.toThrow(AppError);
  });
});

describe("создание и изменение резерва", () => {
  it("изменение уже существующего резерва не создаёт вторую запись", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 3 });
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 5 });
    expect(await prisma.reservation.count({ where: { orderId, productId: pid } })).toBe(1);
    expect((await getAvailableStock(cid, pid)).available).toBe(5);
  });

  it("резерв больше доступного остатка отклоняется", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 8 });
    // При изменении своего резерва он не учитывается в «свободно».
    await expect(
      upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 11 }),
    ).rejects.toThrow(/свободно только 10/);

    const order2 = await prisma.order.create({ data: { companyId: cid, number: "3", clientName: "К3" } });
    await expect(
      upsertReservation({ companyId: cid, orderId: order2.id, productId: pid, quantity: 3 }),
    ).rejects.toThrow(/свободно только 2/);
    expect((await getAvailableStock(cid, pid)).reserved).toBe(8);
  });

  it("чужой заказ, чужой товар и несовпадение компании отклоняются", async () => {
    await expect(
      upsertReservation({ companyId: cid, orderId: otherOrderId, productId: pid, quantity: 1 }),
    ).rejects.toThrow(AppError);
    await expect(
      upsertReservation({ companyId: cid, orderId, productId: otherPid, quantity: 1 }),
    ).rejects.toThrow(AppError);
    await expect(
      upsertReservation({ companyId: otherCid, orderId, productId: pid, quantity: 1 }),
    ).rejects.toThrow(AppError);
    expect(await prisma.reservation.count()).toBe(0);
  });

  it("нельзя резервировать в закрытом заказе и нулевое количество", async () => {
    await expect(
      upsertReservation({ companyId: cid, orderId: closedOrderId, productId: pid, quantity: 1 }),
    ).rejects.toThrow(AppError);
    await expect(
      upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 0 }),
    ).rejects.toThrow(AppError);
    expect(await prisma.reservation.count()).toBe(0);
  });
});

describe("резерв и расход", () => {
  it("расход не трогает чужой резерв", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 8 });
    const order2 = await prisma.order.create({ data: { companyId: cid, number: "3", clientName: "К3" } });
    await expect(addMovement({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 3, orderId: order2.id })).rejects.toThrow(/свободно|резерв/);
    expect(await qty()).toBe(10);
    expect(await prisma.reservation.findFirstOrThrow({ where: { orderId } }).then((r) => r.quantity)).toBe(8);
  });

  it("расход по своему заказу списывает собственный резерв", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 8 });
    await addMovement({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 3, orderId });
    expect(await prisma.reservation.findFirstOrThrow({ where: { orderId, productId: pid } }).then((r) => r.quantity)).toBe(5);
    expect(await prisma.stock.findUniqueOrThrow({ where: { productId: pid } }).then((s) => s.quantity)).toBe(7);
    expect(await getAvailableStock(cid, pid)).toEqual({ stock: 7, reserved: 5, available: 2 });
  });

  it("отмена заказа снимает резерв", async () => {
    await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 4 });
    expect((await getAvailableStock(cid, pid)).available).toBe(6);
    await releaseOrderReservations({ companyId: cid, orderId });
    expect(await prisma.reservation.count({ where: { orderId } })).toBe(0);
    expect((await getAvailableStock(cid, pid)).available).toBe(10);
  });

  it("резерв привязывается к позиции заказа", async () => {
    const item = await upsertOrderItem({ companyId: cid, orderId, productId: pid, quantity: 6 });
    const r = await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 4, orderItemId: item.id });
    expect(r.orderItemId).toBe(item.id);
    await upsertOrderItem({ companyId: cid, orderId, productId: pid, quantity: 5 });
    expect(await prisma.orderItem.count({ where: { orderId, productId: pid } })).toBe(1);
    await expect(upsertReservation({ companyId: cid, orderId: otherOrderId, productId: pid, quantity: 1, orderItemId: item.id })).rejects.toThrow(AppError);
  });

  it("гонка двух резервов не превышает свободный остаток", async () => {
    const order2 = await prisma.order.create({ data: { companyId: cid, number: "3", clientName: "К3" } });
    const res = await Promise.allSettled([
      upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 8 }),
      upsertReservation({ companyId: cid, orderId: order2.id, productId: pid, quantity: 8 }),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getAvailableStock(cid, pid)).reserved).toBe(8);
    expect((await getAvailableStock(cid, pid)).available).toBeGreaterThanOrEqual(0);
  });

  it("старый резерв с orderItemId=NULL и OUT по заказу работают как раньше", async () => {
    // Имитируем старую запись без orderItemId.
    await prisma.reservation.create({
      data: { companyId: cid, orderId, productId: pid, quantity: 4, orderItemId: null },
    });
    expect((await getAvailableStock(cid, pid)).reserved).toBe(4);
    expect((await getAvailableStock(cid, pid)).available).toBe(6);

    await addMovement({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 2, orderId });
    const r = await prisma.reservation.findFirstOrThrow({ where: { companyId: cid, orderId, productId: pid } });
    expect(r.orderItemId).toBeNull();
    expect(r.quantity).toBe(2);
    expect((await prisma.stock.findUniqueOrThrow({ where: { productId: pid } })).quantity).toBe(8);
  });

});
