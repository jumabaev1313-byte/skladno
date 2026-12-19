import { prisma } from "./db";

export class AppError extends Error {}

export const ACTIVE_ORDER_STATUSES = ["in_work", "ready"] as const;

export type MovementKind = "normal" | "inventory" | "reversal";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type MovementInput = {
  companyId: string;
  userId: string;
  productId: string;
  type: "IN" | "OUT";
  quantity: number;
  orderId?: string | null;
  note?: string | null;
  source?: "web" | "bot";
  kind?: MovementKind;
  inventorySessionId?: string | null;
  reversalOfId?: string | null;
};

function assertQty(q: number) {
  if (!Number.isSafeInteger(q) || q <= 0) throw new AppError("Количество должно быть целым числом больше нуля");
}

async function applyStockDelta(
  tx: Tx,
  product: { id: string; name: string },
  type: "IN" | "OUT",
  quantity: number,
) {
  if (type === "IN") {
    await tx.stock.upsert({
      where: { productId: product.id },
      create: { productId: product.id, quantity },
      update: { quantity: { increment: quantity } },
    });
  } else {
    const r = await tx.stock.updateMany({
      where: { productId: product.id, quantity: { gte: quantity } },
      data: { quantity: { decrement: quantity } },
    });
    if (r.count !== 1) throw new AppError(`Недостаточно на складе: «${product.name}»`);
  }
}

// Единственная запись движения и изменения остатка. Вызывается только внутри
// транзакции — обычное движение, инвентаризация и отмена идут через неё.
async function recordMovement(
  tx: Tx,
  a: MovementInput,
  knownProduct?: { id: string; name: string },
  validateOrder = true,
) {
  const q = a.quantity;
  assertQty(q);

  const product = knownProduct ?? await tx.product.findFirst({
    where: { id: a.productId, companyId: a.companyId, isArchived: false },
    select: { id: true, name: true },
  });
  if (!product) throw new AppError("Товар не найден");

  // Отмена копирует номер заказа только для истории: закрытый заказ не должен
  // мешать исправлению уже записанного движения.
  if (validateOrder && a.orderId) {
    const o = await tx.order.findFirst({
      where: { id: a.orderId, companyId: a.companyId, status: { in: [...ACTIVE_ORDER_STATUSES] } },
      select: { id: true },
    });
    if (!o) throw new AppError("Заказ не найден или уже закрыт");
  }

  await applyStockDelta(tx, product, a.type, q);
  return tx.movement.create({
    data: {
      companyId: a.companyId,
      productId: product.id,
      type: a.type,
      quantity: q,
      userId: a.userId,
      orderId: a.orderId || null,
      note: a.note || null,
      source: a.source ?? "web",
      kind: a.kind ?? "normal",
      inventorySessionId: a.inventorySessionId || null,
      reversalOfId: a.reversalOfId || null,
    },
  });
}

export async function addMovement(a: MovementInput) {
  return prisma.$transaction((tx) => recordMovement(tx, a));
}

export type InventoryInput = {
  companyId: string;
  userId: string;
  note?: string | null;
  items: { productId: string; actualQty: number }[];
};

// Инвентаризация: сервер сам перечитывает остатки и считает расхождение.
// Клиентские systemQty/difference в items не принимаются.
export async function applyInventory(a: InventoryInput) {
  if (a.items.length === 0) throw new AppError("Выберите хотя бы один товар для инвентаризации");
  const seen = new Set<string>();
  for (const item of a.items) {
    if (!item.productId) throw new AppError("Не указан товар");
    if (seen.has(item.productId)) throw new AppError("Один товар нельзя считать дважды в одной инвентаризации");
    seen.add(item.productId);
    if (!Number.isSafeInteger(item.actualQty) || item.actualQty < 0) {
      throw new AppError("Фактический остаток должен быть целым числом не меньше нуля");
    }
  }

  return prisma.$transaction(async (tx) => {
    const session = await tx.inventorySession.create({
      data: { companyId: a.companyId, userId: a.userId, note: a.note || null },
    });

    let changed = 0;
    for (const item of a.items) {
      const product = await tx.product.findFirst({
        where: { id: item.productId, companyId: a.companyId, isArchived: false },
        include: { stock: true },
      });
      if (!product) throw new AppError("Товар не найден");

      const systemQty = product.stock?.quantity ?? 0;
      const actualQty = item.actualQty;
      const difference = actualQty - systemQty;

      await tx.inventoryItem.create({
        data: { sessionId: session.id, productId: product.id, systemQty, actualQty, difference },
      });

      if (difference === 0) continue;
      changed += 1;
      await recordMovement(tx, {
        companyId: a.companyId,
        userId: a.userId,
        productId: product.id,
        type: difference > 0 ? "IN" : "OUT",
        quantity: Math.abs(difference),
        note: `Инвентаризация: было ${systemQty}, стало ${actualQty}`,
        kind: "inventory",
        inventorySessionId: session.id,
      }, product);
    }

    return { sessionId: session.id, changed };
  });
}

export type CancelMovementInput = {
  companyId: string;
  userId: string;
  movementId: string;
};

// Отмена движения создаёт встречную запись и не удаляет историю.
export async function cancelMovement(a: CancelMovementInput) {
  return prisma.$transaction(async (tx) => {
    const original = await tx.movement.findFirst({
      where: { id: a.movementId, companyId: a.companyId },
      include: { reversedBy: { select: { id: true } } },
    });
    if (!original) throw new AppError("Движение не найдено");
    if (original.kind === "reversal" || original.reversalOfId) {
      throw new AppError("Нельзя отменить отмену движения");
    }
    if (original.reversedBy) throw new AppError("Это движение уже отменено");

    const product = await tx.product.findFirst({
      where: { id: original.productId, companyId: a.companyId, isArchived: false },
      select: { id: true, name: true },
    });
    if (!product) throw new AppError("Товар не найден");

    const type = original.type === "IN" ? "OUT" : "IN";
    try {
      return await recordMovement(tx, {
        companyId: a.companyId,
        userId: a.userId,
        productId: original.productId,
        type,
        quantity: original.quantity,
        orderId: original.orderId,
        note: `Отмена движения #${original.id.slice(-6)}`,
        kind: "reversal",
        reversalOfId: original.id,
      }, product, false);
    } catch (error) {
      // Уникальный reversalOfId защищает от двойной отмены при гонке запросов.
      if ((error as { code?: string }).code === "P2002") throw new AppError("Это движение уже отменено");
      throw error;
    }
  });
}
