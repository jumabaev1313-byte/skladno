import { prisma } from "./db";
import { assertBillingAllowsWrite } from "./billing";
import {
  AppError,
  lockMovementForUpdate,
  recordMovement,
  type Tx,
} from "./movements";

type MovementDb = Pick<typeof prisma, "movement">;

export type ReturnInput = {
  companyId: string;
  userId: string;
  userRole: string;
  todayStart: Date;
  movementId?: string | null;
  orderId?: string | null;
  productId?: string | null;
  quantity: number;
  reason: string;
  note?: string | null;
  operationId?: string | null;
};

// Возвраты учитываются полной суммой, отменённые возвраты — вычитаются.
// returnOfId у отмены возврата сохраняет ссылку на исходный расход.
async function netReturned(db: MovementDb, companyId: string, sourceId: string) {
  const returns = await db.movement.findMany({
    where: { companyId, returnOfId: sourceId, kind: "return" },
    select: { id: true, quantity: true },
  });
  if (returns.length === 0) return 0;
  const cancelled = await db.movement.aggregate({
    where: {
      companyId,
      reversalOfId: { in: returns.map((r) => r.id) },
      kind: "reversal",
    },
    _sum: { quantity: true },
  });
  return Math.max(0, returns.reduce((sum, r) => sum + r.quantity, 0) - (cancelled._sum.quantity ?? 0));
}

export async function getReturnedQuantity(companyId: string, movementId: string, db: MovementDb = prisma) {
  return netReturned(db, companyId, movementId);
}

type Target = {
  id: string;
  productId: string;
  orderId: string | null;
  quantity: number;
  createdAt: Date;
  userId: string;
  reversedBy?: { id: string } | null;
};

// Возвратmateriala: приходной записью kind=return на конкретный расход.
// При выборе заказа расходы распределяются FIFO. Исходные движения не меняются.
export async function returnMovement(a: ReturnInput) {
  const q = a.quantity;
  if (!Number.isSafeInteger(q) || q <= 0) {
    throw new AppError("Количество возврата должно быть целым числом больше нуля / Miqdor butun son bo'lishi kerak");
  }
  const reason = String(a.reason ?? "").trim();
  if (!reason) {
    throw new AppError("Укажите причину возврата / Qaytarish sababini ko'rsating");
  }
  if (Boolean(a.movementId) === Boolean(a.orderId)) {
    throw new AppError("Выберите расход или заказ / Sarf yoki buyurtmani tanlang");
  }
  if (a.orderId && !a.productId) {
    throw new AppError("Для заказа выберите товар / Buyurtma uchun tovarni tanlang");
  }

  await assertBillingAllowsWrite(a.companyId);

  return prisma.$transaction(async (tx: Tx) => {
    await assertBillingAllowsWrite(a.companyId, tx);
    let targets: Target[] = [];

    if (a.movementId) {
      const m = await tx.movement.findFirst({
        where: { id: a.movementId, companyId: a.companyId },
        include: { reversedBy: { select: { id: true } } },
      });
      if (!m || m.type !== "OUT" || (m.kind !== "normal" && m.kind !== "inventory")) {
        throw new AppError("Расход не найден / Sarf topilmadi");
      }
      await lockMovementForUpdate(tx, m.id);
      if (m.reversedBy) {
        throw new AppError("Нельзя вернуть отменённый расход / Bekor qilingan sarfni qaytarib bo'lmaydi");
      }
      targets = [m];
    } else {
      const rows = await tx.movement.findMany({
        where: {
          companyId: a.companyId,
          orderId: a.orderId as string,
          productId: a.productId as string,
          type: "OUT",
          kind: { in: ["normal", "inventory"] },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      for (const row of rows) await lockMovementForUpdate(tx, row.id);
      const reversals = await tx.movement.findMany({
        where: {
          companyId: a.companyId,
          reversalOfId: { in: rows.map((row) => row.id) },
          kind: "reversal",
        },
        select: { reversalOfId: true },
      });
      const reversedIds = new Set(reversals.map((r) => r.reversalOfId).filter((id): id is string => Boolean(id)));
      targets = rows.filter((row) => !reversedIds.has(row.id)).map((row) => ({ ...row, reversedBy: null }));
    }

    if (targets.length === 0) {
      throw new AppError("Нет расходов для возврата / Qaytarish uchun sarf yo'q");
    }

    if (a.userRole !== "owner") {
      for (const t of targets) {
        if (t.userId !== a.userId) {
          throw new AppError("Можно вернуть только свою операцию / Faqat o'z amalingizni qaytarishingiz mumkin");
        }
        if (t.createdAt < a.todayStart) {
          throw new AppError("Сотрудник может вернуть только сегодняшнюю операцию / Xodim faqat bugungi amalni qaytarishi mumkin");
        }
      }
    }

    const allocations: Array<{ target: Target; take: number }> = [];
    let left = q;
    for (const target of targets) {
      const already = await netReturned(tx, a.companyId, target.id);
      const remaining = target.quantity - already;
      if (remaining <= 0) continue;
      const take = Math.min(left, remaining);
      allocations.push({ target, take });
      left -= take;
      if (left === 0) break;
    }
    if (left > 0) {
      throw new AppError("Нельзя вернуть больше выданного / Qaytarilgan miqdor berilgan miqdordan oshib ketmaydi");
    }

    const created: Array<{ id: string; returnOfId: string | null; quantity: number }> = [];
    for (const { target, take } of allocations) {
      const key = a.operationId?.trim()
        ? `ret:${a.operationId.trim()}:${target.id}`
        : null;
      const movement = await recordMovement(tx, {
        companyId: a.companyId,
        userId: a.userId,
        productId: target.productId,
        type: "IN",
        quantity: take,
        orderId: target.orderId,
        note: a.note || `Возврат материала: ${take} на расход #${target.id.slice(-6)}. Причина: ${reason}`,
        kind: "return",
        returnOfId: target.id,
        reason,
        operationId: key,
      }, undefined, false);
      created.push({ id: movement.id, returnOfId: movement.returnOfId, quantity: movement.quantity });
    }

    return { total: q, movements: created };
  }, { timeout: 30000 });
}
