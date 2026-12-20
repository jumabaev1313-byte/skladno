import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { prisma } from "../src/lib/db";
import { addMovement, applyInventory, cancelMovement, AppError, DuplicateOperationError } from "../src/lib/movements";
import { parseForecastSettings } from "../src/lib/settings";
import { startOfLocalDay } from "../src/lib/time";

let cid = "", uid = "", pid = "", otherCid = "", otherUid = "", otherPid = "";
const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;

// Владелец не ограничен «сегодняшним» днём; роли и дату передаём явно.
const cancel = (
  movementId: string,
  extra: Partial<{ userId: string; userRole: string; todayStart: Date }> = {},
) =>
  cancelMovement({
    companyId: cid,
    userId: uid,
    userRole: "owner",
    movementId,
    todayStart: new Date(0),
    ...extra,
  });

beforeAll(() => {
  execSync("npx prisma db push --skip-generate --force-reset", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
});

beforeEach(async () => {
  // Порядок важен: у InventorySession нет каскада на User/Company.
  for (const m of [
    prisma.inventoryItem,
    prisma.inventorySession,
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
      products: { create: { name: "Профиль" } },
    },
    include: { users: true, products: true },
  });
  const b = await prisma.company.create({
    data: {
      name: "B",
      users: { create: { name: "v", phone: "2", passwordHash: "x" } },
      products: { create: { name: "Чужой" } },
    },
    include: { users: true, products: true },
  });
  cid = a.id;
  uid = a.users[0].id;
  pid = a.products[0].id;
  otherCid = b.id;
  otherUid = b.users[0].id;
  otherPid = b.products[0].id;
  await addMovement({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 10 });
});

describe("инвентаризация", () => {
  it("difference считает сервер: клиентские systemQty и difference игнорируются", async () => {
    const result = await applyInventory({
      companyId: cid,
      userId: uid,
      items: [{ productId: pid, actualQty: 15, systemQty: -100, difference: 999 } as any],
    });

    const item = await prisma.inventoryItem.findUniqueOrThrow({
      where: { sessionId_productId: { sessionId: result.sessionId, productId: pid } },
    });
    expect(item).toMatchObject({ systemQty: 10, actualQty: 15, difference: 5 });
    expect(await qty()).toBe(15);

    const correction = await prisma.movement.findFirst({ where: { inventorySessionId: result.sessionId } });
    expect(correction).toMatchObject({ kind: "inventory", type: "IN", quantity: 5, userId: uid });
    expect(result.changed).toBe(1);
  });

  it("при difference = 0 движение не создаётся", async () => {
    const result = await applyInventory({ companyId: cid, userId: uid, items: [{ productId: pid, actualQty: 10 }] });
    expect(result.changed).toBe(0);
    expect(await prisma.movement.count({ where: { inventorySessionId: result.sessionId } })).toBe(0);
    expect(await prisma.inventoryItem.count({ where: { sessionId: result.sessionId } })).toBe(1);
    expect(await qty()).toBe(10);
  });

  it("недостача создаёт расход той же корректировкой", async () => {
    const result = await applyInventory({ companyId: cid, userId: uid, items: [{ productId: pid, actualQty: 6 }] });
    const correction = await prisma.movement.findFirst({ where: { inventorySessionId: result.sessionId } });
    expect(correction).toMatchObject({ kind: "inventory", type: "OUT", quantity: 4 });
    expect(await qty()).toBe(6);
  });

  it("повтор инвентаризации с тем же ключом не создаёт вторую сессию и корректировку", async () => {
    const key = "inv-web-1";
    const items = [{ productId: pid, actualQty: 12 }];
    await applyInventory({ companyId: cid, userId: uid, items, operationId: key });
    await expect(applyInventory({ companyId: cid, userId: uid, items: [...items], operationId: key })).rejects.toThrow(
      DuplicateOperationError,
    );
    expect(await prisma.inventorySession.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await prisma.movement.count({ where: { kind: "inventory" } })).toBe(1);
    expect(await qty()).toBe(12);
  });

  it("тот же ключ с другим фактическим остатком — ошибка, старая запись не возвращается", async () => {
    const key = "inv-web-2";
    await applyInventory({ companyId: cid, userId: uid, items: [{ productId: pid, actualQty: 9 }], operationId: key });
    await expect(
      applyInventory({ companyId: cid, userId: uid, items: [{ productId: pid, actualQty: 8 }], operationId: key }),
    ).rejects.toThrow(/ключ операции уже использован/);
    expect(await prisma.inventorySession.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await qty()).toBe(9);
  });

  it("один товар нельзя считаться дважды, фактический остаток не бывает отрицательным", async () => {
    await expect(
      applyInventory({
        companyId: cid,
        userId: uid,
        items: [{ productId: pid, actualQty: 1 }, { productId: pid, actualQty: 2 }],
      }),
    ).rejects.toThrow(AppError);
    await expect(
      applyInventory({ companyId: cid, userId: uid, items: [{ productId: pid, actualQty: -1 }] }),
    ).rejects.toThrow(AppError);
    expect(await qty()).toBe(10);
  });

  it("сотрудник не подтверждает инвентаризацию", async () => {
    await expect(
      applyInventory({
        companyId: cid,
        userId: uid,
        actorRole: "warehouse",
        items: [{ productId: pid, actualQty: 11 }],
      }),
    ).rejects.toThrow(/только владелец/);
    expect(await prisma.inventorySession.count()).toBe(0);
    expect(await qty()).toBe(10);
  });

  it("расход во время подсчёта не теряется", async () => {
    const initial = await prisma.movement.findFirstOrThrow({ where: { type: "IN", quantity: 10 } });
    const startedAt = new Date(initial.createdAt.getTime() + 1);
    await addMovement({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 2 });
    expect(await qty()).toBe(8);

    await expect(
      applyInventory({
        companyId: cid,
        userId: uid,
        actorRole: "owner",
        startedAt,
        items: [{ productId: pid, actualQty: 10 }],
      }),
    ).rejects.toThrow(/После начала пересчёта/);
    expect(await qty()).toBe(8);
    expect(await prisma.movement.count({ where: { type: "OUT", quantity: 2 } })).toBe(1);
    expect(await prisma.inventorySession.count()).toBe(0);
  });
});

describe("отмена движений", () => {
  it("нельзя отменить встречную запись", async () => {
    const original = await addMovement({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 2 });
    const reversal = await cancel(original.id);
    await expect(cancel(reversal.id)).rejects.toThrow(/отмен/);
    expect(await prisma.movement.count({ where: { reversalOfId: original.id } })).toBe(1);
  });

  it("повторная отмена даёт понятную ошибку, а не 500", async () => {
    const original = await addMovement({ companyId: cid, userId: uid, productId: pid, type: "IN", quantity: 3 });
    await cancel(original.id);
    await expect(cancel(original.id)).rejects.toThrow(/уже отменено/);
    expect(await prisma.movement.count({ where: { reversalOfId: original.id } })).toBe(1);
  });

  it("отмена, уводящая остаток в минус, отклоняется вместе с обеими записями", async () => {
    await addMovement({ companyId: cid, userId: uid, productId: pid, type: "OUT", quantity: 9 });
    expect(await qty()).toBe(1);
    const incoming = await prisma.movement.findFirstOrThrow({ where: { type: "IN", quantity: 10 } });
    await expect(cancel(incoming.id)).rejects.toThrow(AppError);
    expect(await qty()).toBe(1);
    expect(await prisma.movement.count({ where: { reversalOfId: incoming.id } })).toBe(0);
  });

  it("чужое движение не отменяется", async () => {
    const foreign = await prisma.movement.create({
      data: { companyId: otherCid, productId: otherPid, type: "IN", quantity: 1, userId: otherUid },
    });
    await expect(cancel(foreign.id)).rejects.toThrow(AppError);
    expect(await prisma.movement.count({ where: { reversalOfId: foreign.id } })).toBe(0);
  });

  it("сотрудник не отменяет чужую операцию", async () => {
    const worker = await prisma.user.create({
      data: { companyId: cid, name: "w", phone: "3", passwordHash: "x", role: "warehouse" },
    });
    const foreign = await addMovement({ companyId: cid, userId: worker.id, productId: pid, type: "IN", quantity: 2 });
    await expect(
      cancel(foreign.id, { userId: uid, userRole: "warehouse", todayStart: new Date(0) }),
    ).rejects.toThrow(/только свою/);
    expect(await prisma.movement.count({ where: { reversalOfId: foreign.id } })).toBe(0);
    expect(await qty()).toBe(12);
  });

  it("сотрудник не отменяет свою старую операцию", async () => {
    const old = await prisma.movement.create({
      data: {
        companyId: cid,
        productId: pid,
        type: "IN",
        quantity: 2,
        userId: uid,
        createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      },
    });
    await expect(cancel(old.id, { userRole: "warehouse", todayStart: startOfLocalDay(new Date()) })).rejects.toThrow(
      /сегодняшнюю/,
    );
    expect(await prisma.movement.count({ where: { reversalOfId: old.id } })).toBe(0);
  });

  it("владелец отменяет старое движение: искусственного лимита в 24 часа нет", async () => {
    const old = await prisma.movement.create({
      data: {
        companyId: cid,
        productId: pid,
        type: "IN",
        quantity: 2,
        userId: uid,
        createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      },
    });
    const reversal = await cancel(old.id);
    expect(reversal).toMatchObject({ kind: "reversal", reversalOfId: old.id, type: "OUT", quantity: 2 });
    expect(await qty()).toBe(8);
  });
});

describe("настройки прогноза", () => {
  it("принимает корректные целые положительные дни", () => {
    expect(parseForecastSettings({ forecastDays: 30, lowDays: 7, staleDays: 60 })).toEqual({
      forecastDays: 30,
      lowDays: 7,
      staleDays: 60,
    });
  });

  it("отвергает нецелые, нулевые и нарушающие порядок значения", () => {
    for (const bad of [
      { forecastDays: 30.5, lowDays: 7, staleDays: 60 },
      { forecastDays: 30, lowDays: 0, staleDays: 60 },
      { forecastDays: 7, lowDays: 7, staleDays: 60 },
      { forecastDays: 30, lowDays: 7, staleDays: 20 },
      { forecastDays: "", lowDays: 7, staleDays: 60 },
    ]) {
      expect(() => parseForecastSettings(bad)).toThrow();
    }
    expect(() => parseForecastSettings({ forecastDays: 30, lowDays: 0, staleDays: 60 })).toThrow(/больше нуля/);
    expect(() => parseForecastSettings({ forecastDays: 7, lowDays: 7, staleDays: 60 })).toThrow(/низкого остатка/);
  });
});
