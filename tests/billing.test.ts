import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma } from "../src/lib/db";
import { addMovement, applyInventory, AppError, cancelMovement, DuplicateOperationError } from "../src/lib/movements";
import { returnMovement } from "../src/lib/returns";
import {
  deleteReservation,
  getAvailableStockMap,
  releaseOrderReservations,
  upsertOrderItem,
  upsertReservation,
} from "../src/lib/reservations";
import { movementReportTotals } from "../src/lib/reports";
import { toCsv } from "../src/lib/format";
import {
  addMonthsClamped,
  BILLING_ADMIN_ONLY_MESSAGE,
  BILLING_PAYMENTS_FORBIDDEN_MESSAGE,
  BILLING_READONLY_MESSAGE,
  DAY_MS,
  extendPlanManually,
  isPlanExpired,
  listVisiblePlanPayments,
  nextPaidUntilAfterExtension,
  tariffState,
} from "../src/lib/billing";
import { BillingReadOnlyError } from "../src/lib/errors";

let cid = "", oid = "", wid = "", pid = "", orderId = "";
let cidB = "", oidB = "";
let adminUid = "";
const ORIGINAL_ADMIN_ENV = process.env.PLATFORM_ADMIN_IDS;

const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;
const paidUntilOf = async (companyId = cid) =>
  (await prisma.company.findUniqueOrThrow({ where: { id: companyId } })).paidUntil;
const mv = (type: "IN" | "OUT", quantity: number, extra: object = {}) =>
  addMovement({ companyId: cid, userId: oid, productId: pid, type, quantity, ...extra });
const setExpiry = (date: Date | null, companyId = cid) =>
  prisma.company.update({ where: { id: companyId }, data: { paidUntil: date } });
const extend = (extra: Partial<Parameters<typeof extendPlanManually>[0]> = {}) =>
  extendPlanManually({
    actorUserId: adminUid,
    companyId: cid,
    plan: "business",
    months: 1,
    amount: 250000,
    method: "transfer",
    note: "Оплата по счёту",
    ...extra,
  });

beforeAll(async () => {
  // Асинхронный запуск, чтобы execSync не блокировал event loop воркера и RPC-таймеры vitest.
  await promisify(execFile)(
    process.execPath,
    ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", "--force-reset"],
    { env: { ...process.env, DATABASE_URL: "file:./test.db" }, windowsHide: true },
  );
}, 240_000);

beforeEach(async () => {
  process.env.PLATFORM_ADMIN_IDS = "";
  for (const m of [
    prisma.planPayment,
    prisma.inventoryItem,
    prisma.inventorySession,
    prisma.movement,
    prisma.orderItem,
    prisma.reservation,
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
      users: {
        create: [
          { name: "owner-a", phone: "1", passwordHash: "x", role: "owner" },
          { name: "wh-a", phone: "2", passwordHash: "x", role: "warehouse" },
          { name: "platform-admin", phone: "3", passwordHash: "x", role: "warehouse" },
        ],
      },
      products: { create: [{ name: "Профиль", baseUnit: "шт." }] },
      orders: { create: [{ number: "A-1", clientName: "Клиент А" }] },
    },
    include: { users: true, products: true, orders: true },
  });
  cid = a.id;
  oid = a.users.find((u) => u.role === "owner")!.id;
  wid = a.users.find((u) => u.name === "wh-a")!.id;
  adminUid = a.users.find((u) => u.name === "platform-admin")!.id;
  pid = a.products[0].id;
  orderId = a.orders[0].id;

  const b = await prisma.company.create({
    data: {
      name: "B",
      users: { create: [{ name: "owner-b", phone: "11", passwordHash: "x", role: "owner" }] },
    },
    include: { users: true },
  });
  cidB = b.id;
  oidB = b.users[0].id;

  process.env.PLATFORM_ADMIN_IDS = adminUid;
  await mv("IN", 10);
  await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 2 });
});

afterEach(() => {
  if (ORIGINAL_ADMIN_ENV === undefined) delete process.env.PLATFORM_ADMIN_IDS;
  else process.env.PLATFORM_ADMIN_IDS = ORIGINAL_ADMIN_ENV;
});

describe("срок тарифа истёк: только чтение", () => {
  it("запрещает движения, возвраты, инвентаризацию, резервы и сторно, но чтение/отчёты/экспорт работают и данные не скрыты", async () => {
    const out = await mv("OUT", 3);
    await setExpiry(new Date(Date.now() - 2 * DAY_MS));

    expect(isPlanExpired(await paidUntilOf())).toBe(true);

    // Движения приход/расход
    await expect(mv("IN", 1)).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(mv("OUT", 1)).rejects.toThrow(AppError);
    await expect(mv("OUT", 1)).rejects.toThrow(BillingReadOnlyError);

    // Сторно движения
    await expect(
      cancelMovement({ companyId: cid, userId: oid, userRole: "owner", movementId: out.id, todayStart: new Date(0) }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Возврат
    await expect(
      returnMovement({
        companyId: cid, userId: oid, userRole: "owner", todayStart: new Date(0),
        movementId: out.id, quantity: 1, reason: "Брак",
      }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Инвентаризация, включая инвентаризацию без разницы (создаёт только InventorySession)
    await expect(
      applyInventory({
        companyId: cid, userId: oid, actorRole: "owner",
        items: [{ productId: pid, actualQty: await qty() }],
      }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(
      applyInventory({
        companyId: cid, userId: oid, actorRole: "owner",
        items: [{ productId: pid, actualQty: 5 }],
      }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Резервы и позиции заказов
    await expect(upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 4 })).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(upsertOrderItem({ companyId: cid, orderId, productId: pid, quantity: 5 })).rejects.toThrow(BILLING_READONLY_MESSAGE);
    const res = await prisma.reservation.findFirstOrThrow({ where: { companyId: cid } });
    await expect(deleteReservation({ companyId: cid, reservationId: res.id })).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(releaseOrderReservations({ companyId: cid, orderId })).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Остаток не изменился, резерв не удалён
    expect(await qty()).toBe(7);
    expect(await prisma.reservation.count({ where: { companyId: cid } })).toBe(1);
    expect(await prisma.movement.count({ where: { companyId: cid } })).toBe(2);
    expect(await prisma.inventorySession.count({ where: { companyId: cid } })).toBe(0);

    // Чтение остатков, отчёты и экспорт разрешены
    const products = await prisma.product.findMany({ where: { companyId: cid } });
    expect(products).toHaveLength(1);
    const available = await getAvailableStockMap(cid, [pid]);
    expect(available.has(pid)).toBe(true);
    const movements = await prisma.movement.findMany({ where: { companyId: cid } });
    const totals = movementReportTotals(
      movements.map((m) => ({
        ...m,
        type: m.type as "IN" | "OUT",
        kind: m.kind as "normal" | "inventory" | "reversal" | "return",
      })),
    );
    expect(totals.incomeQty).toBe(10);
    expect(totals.expenseQty).toBe(3);
    const csv = toCsv([["Остаток"], [await qty()]]);
    expect(csv).toContain("7");
  });
});

describe("paidUntil = NULL означает «без ограничений»", () => {
  it("у новой компании paidUntil = NULL, тариф активен, записи разрешены", async () => {
    const company = await prisma.company.findUniqueOrThrow({ where: { id: cid } });
    expect(company.paidUntil).toBeNull();
    expect(company.plan).toBe("trial");
    expect(tariffState(null)).toBe("active");
    expect(tariffState(undefined)).toBe("active");
    expect(isPlanExpired(null)).toBe(false);

    await mv("IN", 5);
    expect(await qty()).toBe(15);
    await upsertOrderItem({ companyId: cid, orderId, productId: pid, quantity: 3 });
    expect(await prisma.orderItem.count({ where: { companyId: cid } })).toBe(1);
  });

  it("статусы active / expiring (7 дней) / expired считаются точно на границах", () => {
    const now = new Date("2026-12-28T12:00:00.000Z");
    expect(tariffState(new Date(now.getTime() - 1), now)).toBe("expired");
    expect(tariffState(now, now)).toBe("expired");
    expect(tariffState(new Date(now.getTime() + 7 * DAY_MS), now)).toBe("expiring");
    expect(tariffState(new Date(now.getTime() + DAY_MS), now)).toBe("expiring");
    expect(tariffState(new Date(now.getTime() + 7 * DAY_MS + 1), now)).toBe("active");
  });
});

describe("ручное продление сдвигает paidUntil", () => {
  it("от будущей даты окончания, если срок ещё не прошёл", async () => {
    const now = new Date("2026-12-28T10:00:00.000Z");
    const future = new Date("2027-01-15T10:00:00.000Z");
    await setExpiry(future);

    const r = await extend({ months: 2, plan: "pro", now, operationId: "ext-future-1" });
    const expected = addMonthsClamped(future, 2);
    expect(r.paidUntil.toISOString()).toBe(expected.toISOString());
    expect(r.previousPaidUntil?.toISOString()).toBe(future.toISOString());

    const company = await prisma.company.findUniqueOrThrow({ where: { id: cid } });
    expect(company.paidUntil?.toISOString()).toBe(expected.toISOString());
    expect(company.plan).toBe("pro");
    expect(company.billingNote).toBe("Оплата по счёту");

    const row = await prisma.planPayment.findFirstOrThrow({ where: { companyId: cid } });
    expect(row).toMatchObject({
      companyId: cid, plan: "pro", months: 2, amount: 250000, method: "transfer",
      note: "Оплата по счёту", createdBy: adminUid, operationId: "ext-future-1",
    });
  });

  it("от текущей даты (сегодня), если срок уже прошёл, и компания снова может писать", async () => {
    const now = new Date();
    await setExpiry(new Date(now.getTime() - 10 * DAY_MS));
    await expect(mv("IN", 1)).rejects.toThrow(BILLING_READONLY_MESSAGE);

    const r = await extend({ months: 1, now, operationId: "ext-past-1" });
    expect(r.paidUntil.toISOString()).toBe(addMonthsClamped(now, 1).toISOString());
    expect(r.paidUntil.getTime()).toBeGreaterThan(now.getTime());
    expect(tariffState(r.paidUntil, now)).not.toBe("expired");

    await mv("IN", 4);
    expect(await qty()).toBe(14);
  });

  it("от текущей даты, если paidUntil был NULL, и ограничение дня конца месяца", async () => {
    const now = new Date("2026-01-31T09:00:00.000Z");
    expect(await paidUntilOf()).toBeNull();
    const r = await extend({ months: 1, now, operationId: "ext-null-1" });
    // 31 января + 1 месяц = 28 февраля (без перехода в март)
    expect(r.paidUntil.toISOString()).toBe("2026-02-28T09:00:00.000Z");
    expect(nextPaidUntilAfterExtension(null, 1, now).toISOString()).toBe("2026-02-28T09:00:00.000Z");
  });
});

describe("продлевать может только администратор платформы из env", () => {
  it("владелец компании (роль owner), не входящий в PLATFORM_ADMIN_IDS, не может продлить", async () => {
    const before = await paidUntilOf();
    await expect(extend({ actorUserId: oid })).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(0);
    expect((await paidUntilOf())?.getTime() ?? null).toBe(before?.getTime() ?? null);
  });

  it("пользователь из PLATFORM_ADMIN_IDS может продлить даже при складской роли в своей компании", async () => {
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { id: adminUid } });
    expect(adminUser.role).toBe("warehouse");
    const r = await extend({ actorUserId: adminUid });
    expect(r.payment.createdBy).toBe(adminUid);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(1);
  });
});

describe("компания видит только свои платежи", () => {
  it("чужие платежи недоступны владельцу компании, доступны только своей компании", async () => {
    await extend({ companyId: cid, operationId: "pay-a" });
    await extend({ companyId: cidB, operationId: "pay-b", note: "Платёж B" });

    const ownList = await listVisiblePlanPayments({ id: oid, companyId: cid });
    expect(ownList).toHaveLength(1);
    expect(ownList[0].companyId).toBe(cid);
    expect(ownList[0].operationId).toBe("pay-a");

    await expect(listVisiblePlanPayments({ id: oid, companyId: cid }, cidB))
      .rejects.toThrow(BILLING_PAYMENTS_FORBIDDEN_MESSAGE);

    // Платформенный админ видит журнал выбранной компании
    const adminView = await listVisiblePlanPayments({ id: adminUid, companyId: cid }, cidB);
    expect(adminView).toHaveLength(1);
    expect(adminView[0].operationId).toBe("pay-b");
  });
});

describe("двойной клик продления (operationId как в #46)", () => {
  it("повтор с тем же operationId не создаёт вторую запись и не сдвигает срок дважды", async () => {
    const future = new Date(Date.now() + 20 * DAY_MS);
    await setExpiry(future);
    const key = "double-click-1";

    await extend({ months: 1, operationId: key });
    const afterFirst = await paidUntilOf();
    expect(afterFirst?.toISOString()).toBe(addMonthsClamped(future, 1).toISOString());

    await expect(extend({ months: 1, operationId: key })).rejects.toThrow(DuplicateOperationError);
    expect(await prisma.planPayment.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(1);
    expect((await paidUntilOf())?.toISOString()).toBe(afterFirst?.toISOString());
  });

  it("одновременный двойной запрос создаёт ровно одну запись", async () => {
    const future = new Date(Date.now() + 20 * DAY_MS);
    await setExpiry(future);
    const key = "race-extend-1";
    const results = await Promise.allSettled([
      extend({ months: 3, operationId: key }),
      extend({ months: 3, operationId: key }),
      extend({ months: 3, operationId: key }),
    ]);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await prisma.planPayment.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    const expected = addMonthsClamped(future, 3).toISOString();
    expect((await paidUntilOf())?.toISOString()).toBe(expected);
  });

  it("тот же ключ с другой суммой отклоняется, разные ключи накапливаются (append-only)", async () => {
    await extend({ months: 1, amount: 100000, operationId: "seq-1" });
    await expect(extend({ months: 1, amount: 200000, operationId: "seq-1" })).rejects.toThrow(AppError);
    await extend({ months: 1, amount: 100000, operationId: "seq-2" });

    const rows = await prisma.planPayment.findMany({ where: { companyId: cid }, orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.operationId)).toEqual(["seq-1", "seq-2"]);
  });
});
