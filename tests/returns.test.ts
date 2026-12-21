import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { addMovement, AppError, cancelMovement, DuplicateOperationError } from "../src/lib/movements";
import { getReturnedQuantity, returnMovement } from "../src/lib/returns";
import { startOfLocalDay } from "../src/lib/time";

let cid = "", oid = "", wid = "", pid = "", orderId = "";
const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;
const mv = (type: "IN" | "OUT", quantity: number, extra: object = {}) =>
  addMovement({ companyId: cid, userId: oid, productId: pid, type, quantity, ...extra });
const asOwner = (extra: object = {}) => ({
  companyId: cid, userId: oid, userRole: "owner", todayStart: new Date(0), quantity: 0, reason: "", ...extra,
});

beforeAll(() => {
  execSync("node node_modules/prisma/build/index.js db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  for (const m of [prisma.movement, prisma.orderItem, prisma.reservation, prisma.stock, prisma.order, prisma.product, prisma.user, prisma.company]) {
    await (m as any).deleteMany();
  }
  const a = await prisma.company.create({
    data: {
      name: "A",
      users: {
        create: [
          { name: "o", phone: "1", passwordHash: "x", role: "owner" },
          { name: "w", phone: "2", passwordHash: "x", role: "warehouse" },
        ],
      },
      products: { create: [{ name: "Профиль", baseUnit: "шт." }] },
      orders: { create: [{ number: "1", clientName: "К" }] },
    },
    include: { users: true, products: true, orders: true },
  });
  cid = a.id;
  oid = a.users.find((u) => u.role === "owner")!.id;
  wid = a.users.find((u) => u.role === "warehouse")!.id;
  pid = a.products[0].id;
  orderId = a.orders[0].id;
  await mv("IN", 10);
});

describe("возврат материала", () => {
  it("возврат на расход создаёт приход kind=return с причиной и не меняет исходную запись", async () => {
    const issued = await mv("OUT", 4, { orderId });
    const r = await returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "ret-1" }));
    expect(r.total).toBe(2);
    const created = await prisma.movement.findUniqueOrThrow({ where: { id: r.movements[0].id } });
    expect(created).toMatchObject({ type: "IN", kind: "return", quantity: 2, returnOfId: issued.id, reason: "Брак", orderId });
    expect(await prisma.movement.findUniqueOrThrow({ where: { id: issued.id } })).toMatchObject({ type: "OUT", quantity: 4, kind: "normal" });
    expect(await qty()).toBe(8);
  });

  it("сумма частичных возвратов не может превысить выданное", async () => {
    const issued = await mv("OUT", 3, { orderId });
    await returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "ret-a" }));
    await expect(
      returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "ret-b" })),
    ).rejects.toThrow(/больше выданного|Qaytarilgan/);
    expect(await getReturnedQuantity(cid, issued.id)).toBe(2);
    expect(await qty()).toBe(9);
  });

  it("возврат по заказу распределяется FIFO по расходам", async () => {
    const first = await mv("OUT", 2, { orderId });
    const second = await mv("OUT", 3, { orderId });
    await prisma.movement.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 5000) } });
    const r = await returnMovement(asOwner({ orderId, productId: pid, quantity: 4, reason: "Излишек", operationId: "ret-fifo" }));
    expect(r.movements.map((m) => [m.returnOfId, m.quantity])).toEqual([[first.id, 2], [second.id, 2]]);
    expect(await qty()).toBe(9);
  });

  it("сотрудник возвращает только свой расход за сегодня", async () => {
    const own = await mv("OUT", 2, { userId: wid });
    const foreign = await mv("OUT", 2);
    const old = await mv("OUT", 2, { userId: wid });
    await prisma.movement.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    const staff = (extra: object) => ({ companyId: cid, userId: wid, userRole: "warehouse", todayStart: startOfLocalDay(new Date()), quantity: 0, reason: "", ...extra });
    await expect(returnMovement(staff({ movementId: foreign.id, quantity: 1, reason: "Брак" }))).rejects.toThrow(/только свою/);
    await expect(returnMovement(staff({ movementId: old.id, quantity: 1, reason: "Брак" }))).rejects.toThrow(/сегодняшнюю/);
    await returnMovement(staff({ movementId: own.id, quantity: 1, reason: "Брак", operationId: "ret-own" }));
    expect(await getReturnedQuantity(cid, own.id)).toBe(1);
  });

  it("отменённый расход вернуть нельзя", async () => {
    const issued = await mv("OUT", 2, { orderId });
    await cancelMovement({ companyId: cid, userId: oid, userRole: "owner", movementId: issued.id, todayStart: new Date(0) });
    await expect(returnMovement(asOwner({ movementId: issued.id, quantity: 1, reason: "Брак" }))).rejects.toThrow(/отмен/);
    expect(await prisma.movement.count({ where: { returnOfId: issued.id, kind: "return" } })).toBe(0);
  });

  it("расход с возвратами нельзя отменить целиком", async () => {
    const issued = await mv("OUT", 3, { orderId });
    await returnMovement(asOwner({ movementId: issued.id, quantity: 1, reason: "Брак", operationId: "ret-lock" }));
    await expect(
      cancelMovement({ companyId: cid, userId: oid, userRole: "owner", movementId: issued.id, todayStart: new Date(0) }),
    ).rejects.toThrow(/возврат|Qaytarish/);
    expect(await prisma.movement.count({ where: { reversalOfId: issued.id } })).toBe(0);
  });

  it("отмена возврата уменьшает уже возвращённое количество", async () => {
    const issued = await mv("OUT", 3, { orderId });
    const r = await returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "ret-cancel" }));
    expect(await getReturnedQuantity(cid, issued.id)).toBe(2);
    await cancelMovement({ companyId: cid, userId: oid, userRole: "owner", movementId: r.movements[0].id, todayStart: new Date(0) });
    expect(await getReturnedQuantity(cid, issued.id)).toBe(0);
    await returnMovement(asOwner({ movementId: issued.id, quantity: 3, reason: "Брак", operationId: "ret-after-cancel" }));
    expect(await getReturnedQuantity(cid, issued.id)).toBe(3);
    expect(await qty()).toBe(10);
  });

  it("двойное нажатие с одним operationId создаёт один возврат", async () => {
    const issued = await mv("OUT", 4, { orderId });
    const res = await Promise.allSettled([
      returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "ret-double" })),
      returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "ret-double" })),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(res.some((r) => r.status === "rejected" && r.reason instanceof DuplicateOperationError)).toBe(true);
    expect(await prisma.movement.count({ where: { returnOfId: issued.id, kind: "return" } })).toBe(1);
    expect(await qty()).toBe(8);
  });

  it("гонка двух возвратов не превышает выданное", async () => {
    const issued = await mv("OUT", 3, { orderId });
    const res = await Promise.allSettled([
      returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "race-1" })),
      returnMovement(asOwner({ movementId: issued.id, quantity: 2, reason: "Брак", operationId: "race-2" })),
    ]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await getReturnedQuantity(cid, issued.id)).toBe(2);
    expect(await qty()).toBe(9);
  });

  it("причина обязательна и записывается в movement.reason", async () => {
    const issued = await mv("OUT", 2, { orderId });
    await expect(returnMovement(asOwner({ movementId: issued.id, quantity: 1, reason: "" }))).rejects.toThrow(AppError);
    await returnMovement(asOwner({ movementId: issued.id, quantity: 1, reason: "Ремонт", operationId: "ret-reason" }));
    expect(await prisma.movement.findFirstOrThrow({ where: { kind: "return" } }).then((m) => m.reason)).toBe("Ремонт");
  });
});
