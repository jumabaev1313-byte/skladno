import { prisma } from "./db";

export class AppError extends Error {}

export type MovementInput = {
  companyId: string;
  userId: string;
  productId: string;
  type: "IN" | "OUT";
  quantity: number;
  orderId?: string | null;
  note?: string | null;
  source?: "web" | "bot";
};

// Единственное место, где меняется остаток. Минус невозможен:
// списание выполняется одним условным обновлением внутри транзакции.
export async function addMovement(a: MovementInput) {
  const q = a.quantity;
  if (!Number.isSafeInteger(q) || q <= 0) throw new AppError("Количество должно быть целым числом больше нуля");
  return prisma.$transaction(async (tx) => {
    const p = await tx.product.findFirst({ where: { id: a.productId, companyId: a.companyId, isArchived: false } });
    if (!p) throw new AppError("Товар не найден");
    if (a.orderId) {
      const o = await tx.order.findFirst({ where: { id: a.orderId, companyId: a.companyId, status: { in: ["in_work", "ready"] } } });
      if (!o) throw new AppError("Заказ не найден или уже закрыт");
    }
    if (a.type === "IN") {
      await tx.stock.upsert({ where: { productId: p.id }, create: { productId: p.id, quantity: q }, update: { quantity: { increment: q } } });
    } else {
      const r = await tx.stock.updateMany({ where: { productId: p.id, quantity: { gte: q } }, data: { quantity: { decrement: q } } });
      if (r.count !== 1) throw new AppError(`Недостаточно на складе: «${p.name}»`);
    }
    return tx.movement.create({
      data: {
        companyId: a.companyId,
        productId: p.id,
        type: a.type,
        quantity: q,
        userId: a.userId,
        orderId: a.orderId || null,
        note: a.note || null,
        source: a.source ?? "web",
      },
    });
  });
}
