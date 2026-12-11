import { prisma } from "./db";
import { ownerChatIds, sendTelegram } from "./telegram";

type Move = {
  companyId: string;
  productId: string;
  type: "IN" | "OUT";
  quantity: number;
  actorId?: string;
};

// Уведомляем владельца только в момент, когда остаток впервые опустился
// до минимума или ниже — без спама на каждое следующее списание.
export async function notifyLowStockAfterMove(move: Move) {
  if (move.type !== "OUT" || move.quantity <= 0) return;
  try {
    const product = await prisma.product.findFirst({
      where: { id: move.productId, companyId: move.companyId },
      include: { stock: true, company: true },
    });
    if (!product || product.isArchived || product.minStock <= 0) return;

    const after = product.stock?.quantity ?? 0;
    const before = after + move.quantity;
    if (before <= product.minStock || after > product.minStock) return;

    const owners = await ownerChatIds(move.companyId);
    if (owners.length === 0) return;

    const uz = product.company.language === "uz";
    const text = uz
      ? [
          "⚠️ Kam qoldiq",
          `${product.name}: ${after} ${product.unit} qoldi (minimal ${product.minStock}).`,
          "Zaxirani to‘ldirish vaqti keldi.",
        ].join("\n")
      : [
          "⚠️ Низкий остаток",
          `${product.name}: осталось ${after} ${product.unit} (минимум ${product.minStock}).`,
          "Пора пополнить запас.",
        ].join("\n");

    await Promise.all(
      owners
        .filter((owner) => owner.id !== move.actorId && owner.telegramId)
        .map((owner) => sendTelegram(owner.telegramId, text)),
    );
  } catch (error) {
    // Уведомление не должно ломать складскую операцию.
    console.error("Не удалось отправить уведомление о низком остатке:", error);
  }
}
