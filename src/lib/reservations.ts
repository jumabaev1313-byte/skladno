import { prisma } from "./db";
import { AppError, ACTIVE_ORDER_STATUSES } from "./movements";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Db = typeof prisma | Tx;

export type StockSnapshot = {
  stock: number;
  reserved: number;
  available: number;
};

const snapshot = (stock: number, reserved: number): StockSnapshot => ({
  stock,
  reserved,
  available: stock - reserved,
});

// Одиночная формула доступного остатка: склад минус резервы активных заказов.
async function readAvailable(
  companyId: string,
  productId: string,
  db: Db,
  excludeReservationId?: string,
) {
  const [stockRow, reservedRow] = await Promise.all([
    db.stock.findUnique({ where: { productId }, select: { quantity: true } }),
    db.reservation.aggregate({
      where: {
        companyId,
        productId,
        ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}),
        order: { status: { in: [...ACTIVE_ORDER_STATUSES] } },
      },
      _sum: { quantity: true },
    }),
  ]);
  return snapshot(stockRow?.quantity ?? 0, reservedRow._sum.quantity ?? 0);
}

export async function getAvailableStock(
  companyId: string,
  productId: string,
  db: Db = prisma,
): Promise<StockSnapshot> {
  return readAvailable(companyId, productId, db);
}

export async function getAvailableStockMap(
  companyId: string,
  productIds: string[],
  db: Db = prisma,
): Promise<Map<string, StockSnapshot>> {
  if (productIds.length === 0) return new Map<string, StockSnapshot>();
  const [stocks, reserves] = await Promise.all([
    db.stock.findMany({
      where: { productId: { in: productIds } },
      select: { productId: true, quantity: true },
    }),
    db.reservation.groupBy({
      by: ["productId"],
      where: {
        companyId,
        productId: { in: productIds },
        order: { status: { in: [...ACTIVE_ORDER_STATUSES] } },
      },
      _sum: { quantity: true },
    }),
  ]);
  const stockMap = new Map(stocks.map((s) => [s.productId, s.quantity]));
  const reserveMap = new Map(reserves.map((r) => [r.productId, r._sum.quantity ?? 0]));
  const out = new Map<string, StockSnapshot>();
  for (const id of productIds) {
    out.set(id, snapshot(stockMap.get(id) ?? 0, reserveMap.get(id) ?? 0));
  }
  return out;
}

// Проверка и компании заказа, и компании товара, и лимита доступного остатка.
export async function assertReservationAllowed(input: {
  companyId: string;
  orderId: string;
  productId: string;
  quantity: number;
  excludeReservationId?: string;
  db?: Db;
}) {
  const db = input.db ?? prisma;
  const { companyId, orderId, productId, quantity } = input;
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new AppError("Количество резерва должно быть целым числом больше нуля");
  }
  const [order, product] = await Promise.all([
    db.order.findFirst({ where: { id: orderId, companyId }, select: { id: true, status: true } }),
    db.product.findFirst({
      where: { id: productId, companyId, isArchived: false },
      select: { id: true, name: true },
    }),
  ]);
  if (!order) throw new AppError("Заказ не найден");
  if (!product) throw new AppError("Товар не найден");
  if (!ACTIVE_ORDER_STATUSES.includes(order.status as (typeof ACTIVE_ORDER_STATUSES)[number])) {
    throw new AppError("Резервировать можно только активный заказ");
  }

  const available = await readAvailable(companyId, productId, db, input.excludeReservationId);
  if (quantity > available.available) {
    throw new AppError(
      `Нельзя зарезервировать ${quantity}: свободно только ${Math.max(available.available, 0)} (${product.name})`,
    );
  }
  return available;
}

export async function upsertReservation(input: {
  companyId: string;
  orderId: string;
  productId: string;
  quantity: number;
}) {
  const { companyId, orderId, productId, quantity } = input;
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new AppError("Количество резерва должно быть целым числом больше нуля");
  }
  return prisma.$transaction(async (tx) => {
    const existing = await tx.reservation.findUnique({
      where: { orderId_productId: { orderId, productId } },
      select: { id: true, companyId: true },
    });
    // Уникальность пары orderId+productId глобальна: чужую запись трогать нельзя.
    if (existing && existing.companyId !== companyId) throw new AppError("Резерв не найден");

    await assertReservationAllowed({
      companyId,
      orderId,
      productId,
      quantity,
      excludeReservationId: existing?.id,
      db: tx,
    });

    if (existing) {
      return tx.reservation.update({ where: { id: existing.id }, data: { quantity } });
    }
    return tx.reservation.create({ data: { companyId, orderId, productId, quantity } });
  });
}

export async function deleteReservation(input: { companyId: string; reservationId: string }) {
  const r = await prisma.reservation.deleteMany({
    where: { id: input.reservationId, companyId: input.companyId },
  });
  if (r.count !== 1) throw new AppError("Резерв не найден");
}
