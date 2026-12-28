import { prisma } from "./db";
import { AppError, DuplicateOperationError } from "./errors";
import { assertBillingAllowsWrite } from "./billing";

export { AppError, DuplicateOperationError };

// Повтор того же operationId с теми же параметрами: операция уже учтена.
export const ACTIVE_ORDER_STATUSES = ["in_work", "ready"] as const;

export type MovementKind = "normal" | "inventory" | "reversal" | "return";

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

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
  returnOfId?: string | null;
  reason?: string | null;
  // Ключ идемпотентности (web-форма / бот). Повтор с тем же ключом и теми же
  // параметрами не создаёт вторую запись. Повтор с другим смыслом — ошибка.
  operationId?: string | null;
};

function normalizeOperationId(value?: string | null) {
  const v = typeof value === "string" ? value.trim() : "";
  return v ? v : null;
}

function sameMovement(a: MovementInput, b: { productId: string; type: string; quantity: number; orderId: string | null; kind: string; returnOfId?: string | null; reason?: string | null }) {
  return (
    a.productId === b.productId &&
    a.type === b.type &&
    a.quantity === b.quantity &&
    (a.orderId || null) === (b.orderId || null) &&
    (a.kind ?? "normal") === b.kind &&
    (a.returnOfId || null) === (b.returnOfId || null) &&
    (a.reason || null) === (b.reason || null)
  );
}

export function isUniqueError(error: unknown) {
  return Boolean(error && typeof error === "object" && (error as { code?: string }).code === "P2002");
}

// Если колонка operationId ещё не применена в БД (порядок выката: миграция до кода),
// сохраняем движение без ключа, чтобы не ронять учёт. После применения миграции
// защита от дублей включится автоматически.
function isMissingOperationIdColumn(error: unknown) {
  const e = error as { code?: string; message?: string; meta?: { column?: string } } | null;
  const msg = String(e?.message ?? "");
  return (
    (e?.code === "P2022" && String(e?.meta?.column ?? "").includes("operationId")) ||
    (e?.code === "P2009" && msg.includes("operationId")) ||
    ((e?.code === "P2010" || e?.code === "P2011" || msg.includes("operationId")) && msg.toLowerCase().includes("column"))
  );
}

function assertQty(q: number) {
  if (!Number.isSafeInteger(q) || q <= 0) throw new AppError("Количество должно быть целым числом больше нуля");
}

function isSqlite() {
  return String(process.env.DATABASE_URL ?? "").startsWith("file:");
}

// Блокировки строк нужны только на Postgres: SQLite сериализует транзакции сам.
export async function lockStockForUpdate(tx: Tx, productId: string) {
  if (isSqlite()) return;
  await tx.$queryRaw`SELECT "productId" FROM "Stock" WHERE "productId" = ${productId} FOR UPDATE`;
}

export async function lockReservationRowsForUpdate(tx: Tx, companyId: string, productId: string) {
  if (isSqlite()) return;
  await tx.$queryRaw`SELECT "id" FROM "Reservation" WHERE "companyId" = ${companyId} AND "productId" = ${productId} FOR UPDATE`;
}

export async function lockMovementForUpdate(tx: Tx, movementId: string) {
  if (isSqlite()) return;
  await tx.$queryRaw`SELECT "id" FROM "Movement" WHERE "id" = ${movementId} FOR UPDATE`;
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
export async function recordMovement(
  tx: Tx,
  a: MovementInput,
  knownProduct?: { id: string; name: string },
  validateOrder = true,
) {
  // Срок тарифа истёк: запись движений (в т.ч. возвратов и сторно) запрещена в транзакции.
  await assertBillingAllowsWrite(a.companyId, tx);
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

  const operationId = normalizeOperationId(a.operationId);
  if (operationId) {
    const existing = await tx.movement.findUnique({
      where: { companyId_operationId: { companyId: a.companyId, operationId } },
    });
    if (existing) {
      if (!sameMovement(a, existing)) throw new AppError("Этот ключ операции уже использован для другого действия / Bu operatsiya kaliti boshqa harakat uchun ishlatilgan");
      throw new DuplicateOperationError();
    }
  }

  // Блокируем остаток и резервы до чтения: две параллельные операции не должны
  // увидеть один и тот же свободный остаток.
  await lockStockForUpdate(tx, product.id);

  let ownReservation: { id: string; quantity: number } | null = null;
  let consumeReservation = 0;
  if (a.type === "OUT" && validateOrder && a.orderId) {
    await lockReservationRowsForUpdate(tx, a.companyId, product.id);
    const reservations = await tx.reservation.findMany({
      where: {
        companyId: a.companyId,
        productId: product.id,
        order: { status: { in: [...ACTIVE_ORDER_STATUSES] } },
      },
      select: { id: true, orderId: true, quantity: true },
    });
    const stockRow = await tx.stock.findUnique({
      where: { productId: product.id },
      select: { quantity: true },
    });
    const reserved = reservations.reduce((sum, r) => sum + r.quantity, 0);
    const onHand = stockRow?.quantity ?? 0;
    ownReservation = reservations.find((r) => r.orderId === a.orderId) ?? null;
    const availableForOrder = onHand - reserved + (ownReservation?.quantity ?? 0);
    if (q > availableForOrder) {
      throw new AppError(
        `Недостаточно свободного остатка: «${product.name}». На складе ${onHand}, резерв ${reserved}, из них под этот заказ ${ownReservation?.quantity ?? 0}. / Yetarli bo'sh qoldiq yo'q`,
      );
    }
    if (ownReservation) consumeReservation = Math.min(q, ownReservation.quantity);
  }

  await applyStockDelta(tx, product, a.type, q);

  if (consumeReservation > 0 && ownReservation) {
    if (consumeReservation === ownReservation.quantity) {
      await tx.reservation.deleteMany({ where: { id: ownReservation.id, companyId: a.companyId } });
    } else {
      const updated = await tx.reservation.updateMany({
        where: { id: ownReservation.id, companyId: a.companyId, quantity: { gte: consumeReservation } },
        data: { quantity: { decrement: consumeReservation } },
      });
      if (updated.count !== 1) {
        throw new AppError("Резерв изменился одновременно с расходом. Повторите операцию. / Zaxira bir vaqtda o'zgardi. Qayta urining.");
      }
    }
  }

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
      returnOfId: a.returnOfId || null,
      reason: a.reason || null,
      ...(operationId ? { operationId } : {}),
    },
  });
}

export async function addMovement(a: MovementInput) {
  const operationId = normalizeOperationId(a.operationId);
  try {
    return await prisma.$transaction((tx) => recordMovement(tx, a), { timeout: 30000 });
  } catch (error) {
    // Гонка: параллельный дубль упёрся в unique(companyId,operationId).
    // Перечитываем вне транзакции: в Postgres после ошибки транзакция не годится
    // для следующих запросов.
    if (operationId && isUniqueError(error)) {
      const existing = await prisma.movement.findUnique({
        where: { companyId_operationId: { companyId: a.companyId, operationId } },
      });
      if (existing && sameMovement(a, existing)) throw new DuplicateOperationError();
      if (existing) throw new AppError("Этот ключ операции уже использован для другого действия / Bu operatsiya kaliti boshqa harakat uchun ishlatilgan");
    }
    // Миграция ещё не применена: повторяем всю операцию без ключа, чтобы не
    // ронять учёт. Внутри уже прерванной транзакции это делать нельзя.
    if (operationId && isMissingOperationIdColumn(error)) {
      return prisma.$transaction((tx) => recordMovement(tx, { ...a, operationId: null }), { timeout: 30000 });
    }
    if (a.reversalOfId && isUniqueError(error)) throw new AppError("Это движение уже отменено");
    throw error;
  }
}

export type InventoryInput = {
  companyId: string;
  userId: string;
  actorRole?: string;
  startedAt?: Date | null;
  note?: string | null;
  items: { productId: string; actualQty: number }[];
  operationId?: string | null;
};

function sameInventory(a: InventoryInput, b: { items: Array<{ productId: string; actualQty: number }> }) {
  const key = (items: Array<{ productId: string; actualQty: number }>) =>
    [...items].map((i) => `${i.productId}:${i.actualQty}`).sort().join("|");
  return key(a.items) === key(b.items);
}

// Инвентаризация: сервер сам перечитывает остатки и считает расхождение.
// Клиентские systemQty/difference в items не принимаются.
export async function applyInventory(a: InventoryInput) {
  await assertBillingAllowsWrite(a.companyId);
  if (a.actorRole && a.actorRole !== "owner")
    throw new AppError("Подтвердить инвентаризацию может только владелец / Inventarizatsiyani faqat egasi tasdiqlaydi");
  if (a.startedAt && !Number.isNaN(a.startedAt.getTime())) {
    const moved = await prisma.movement.findFirst({
      where: { companyId: a.companyId, createdAt: { gt: a.startedAt } },
      select: { id: true },
    });
    if (moved)
      throw new AppError("После начала пересчёта были движения. Обновите страницу и проверьте количества. / Hisoblash boshlanganidan keyin harakatlar bo'ldi. Sahifani yangilang.");
  }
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

  const operationId = normalizeOperationId(a.operationId);
  try {
    return await prisma.$transaction(async (tx) => {
      if (operationId) {
        const existing = await tx.inventorySession.findUnique({
          where: { companyId_operationId: { companyId: a.companyId, operationId } },
          include: { items: true },
        });
        if (existing) {
          if (!sameInventory(a, existing)) throw new AppError("Этот ключ операции уже использован для другой инвентаризации / Bu kalit boshqa inventarizatsiya uchun ishlatilgan");
          throw new DuplicateOperationError();
        }
      }
      const session = await tx.inventorySession.create({
        data: { companyId: a.companyId, userId: a.userId, note: a.note || null, ...(operationId ? { operationId } : {}) },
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
          // Свои ключи для корректировок: разные товары не сталкиваются,
          // а повтор той же сессии не создаст вторую запись.
          operationId: operationId ? `inv:${operationId}:${product.id}` : null,
        }, product);
      }

      return { sessionId: session.id, changed };
    }, { timeout: 30000 });
  } catch (error) {
    if (operationId && isUniqueError(error)) {
      const existing = await prisma.inventorySession.findUnique({
        where: { companyId_operationId: { companyId: a.companyId, operationId } },
        include: { items: true },
      });
      if (existing && sameInventory(a, existing)) throw new DuplicateOperationError();
      if (existing) throw new AppError("Этот ключ операции уже использован для другой инвентаризации / Bu kalit boshqa inventarizatsiya uchun ishlatilgan");
    }
    if (operationId && isMissingOperationIdColumn(error)) {
      return applyInventory({ ...a, operationId: null });
    }
    throw error;
  }
}

export type CancelMovementInput = {
  companyId: string;
  userId: string;
  userRole: string;
  movementId: string;
  todayStart: Date;
};

// Отмена движения создаёт встречную запись и не удаляет историю.
export async function cancelMovement(a: CancelMovementInput) {
  await assertBillingAllowsWrite(a.companyId);
  return prisma.$transaction(async (tx) => {
    const original = await tx.movement.findFirst({
      where: { id: a.movementId, companyId: a.companyId },
      include: { reversedBy: { select: { id: true } } },
    });
    if (!original) throw new AppError("Движение не найдено / Harakat topilmadi");
    await lockMovementForUpdate(tx, original.id);
    await lockStockForUpdate(tx, original.productId);
    if (original.kind === "reversal" || original.reversalOfId) {
      throw new AppError("Нельзя отменить отмену движения / Bekor qilish harakatini bekor qilib bo'lmaydi");
    }
    if (original.reversedBy) throw new AppError("Это движение уже отменено / Bu harakat allaqachon bekor qilingan");

    if (original.kind === "normal" && original.type === "OUT") {
      const returns = await tx.movement.findMany({
        where: { companyId: a.companyId, returnOfId: original.id, kind: "return" },
        select: { id: true, quantity: true },
      });
      const cancelledReturns = returns.length
        ? await tx.movement.aggregate({
            where: {
              companyId: a.companyId,
              reversalOfId: { in: returns.map((r) => r.id) },
              kind: "reversal",
            },
            _sum: { quantity: true },
          })
        : null;
      const netReturned = returns.reduce((sum, r) => sum + r.quantity, 0) - (cancelledReturns?._sum.quantity ?? 0);
      if (netReturned > 0) {
        throw new AppError("Расход с возвратами нельзя отменить целиком. Сначала отмените возвраты. / Qaytarishlari bor harakatni to'liq bekor qilib bo'lmaydi. Avval qaytarishlarni bekor qiling.");
      }
    }

    if (a.userRole !== "owner") {
      if (original.userId !== a.userId) {
        throw new AppError("Можно отменить только свою операцию / Faqat o'z amalingizni bekor qilishingiz mumkin");
      }
      if (original.createdAt < a.todayStart) {
        throw new AppError("Сотрудник может отменить только сегодняшнюю операцию / Xodim faqat bugungi amalni bekor qilishi mumkin");
      }
    }

    const product = await tx.product.findFirst({
      where: { id: original.productId, companyId: a.companyId, isArchived: false },
      select: { id: true, name: true },
    });
    if (!product) throw new AppError("Товар не найден / Tovar topilmadi");

    const type = original.type === "IN" ? "OUT" : "IN";
    try {
      return await recordMovement(tx, {
        companyId: a.companyId,
        userId: a.userId,
        productId: original.productId,
        type,
        quantity: original.quantity,
        orderId: original.orderId,
        note: original.kind === "return"
          ? `Отмена возврата #${original.id.slice(-6)}`
          : `Отмена движения #${original.id.slice(-6)}`,
        kind: "reversal",
        reversalOfId: original.id,
        returnOfId: original.kind === "return" ? original.returnOfId : null,
        reason: original.kind === "return" ? "Отмена возврата / Qaytarishni bekor qilish" : null,
      }, product, false);
    } catch (error) {
      // Уникальный reversalOfId защищает от двойной отмены при гонке запросов.
      if ((error as { code?: string }).code === "P2002") throw new AppError("Это движение уже отменено / Bu harakat allaqachon bekor qilingan");
      throw error;
    }
  }, { timeout: 30000 });
}
