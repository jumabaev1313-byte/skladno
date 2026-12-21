import { prisma } from "./db";
import { addMovement, AppError } from "./movements";

// Все количества хранятся в базовой единице. Коэффициент — сколько базовых
// единиц в одной единице ввода (упаковка = 10 шт., метр = 2 шт. и т.д.).
export function toBaseQuantity(quantity: number, factor: number) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    throw new AppError("Количество должно быть целым числом больше нуля / Miqdor butun son bo'lishi kerak");
  }
  if (!Number.isSafeInteger(factor) || factor <= 0) {
    throw new AppError("Коэффициент должен быть целым числом больше нуля / Koeffitsiyent butun son bo'lishi kerak");
  }
  return quantity * factor;
}

export function fromBaseQuantity(baseQuantity: number, factor: number) {
  if (!Number.isSafeInteger(baseQuantity) || baseQuantity < 0) {
    throw new AppError("Базовое количество должно быть целым неотрицательным числом / Asosiy miqdor butun son bo'lishi kerak");
  }
  if (!Number.isSafeInteger(factor) || factor <= 0) {
    throw new AppError("Коэффициент должен быть целым числом больше нуля / Koeffitsiyent butun son bo'lishi kerak");
  }
  if (baseQuantity % factor !== 0) {
    throw new AppError(
      `Пересчёт даёт дробь: ${baseQuantity} / ${factor}. Округление запрещено / Butun son bo'lmaydi, yaxlitlash taqiqlangan`,
    );
  }
  return baseQuantity / factor;
}

export async function toBaseAmount(input: {
  companyId: string;
  productId: string;
  unit: string;
  quantity: number;
}) {
  const unit = String(input.unit ?? "").trim();
  if (!unit) {
    throw new AppError("Выберите единицу измерения / O'lchov birligini tanlang");
  }
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0) {
    throw new AppError("Количество должно быть целым числом больше нуля / Miqdor butun son bo'lishi kerak");
  }
  const product = await prisma.product.findFirst({
    where: { id: input.productId, companyId: input.companyId, isArchived: false },
    select: {
      id: true,
      unit: true,
      baseUnit: true,
      unitConversions: { select: { unit: true, factor: true } },
    },
  });
  if (!product) throw new AppError("Товар не найден / Tovar topilmadi");

  const baseUnit = product.baseUnit?.trim() || product.unit?.trim() || "шт.";
  let factor = 1;
  if (unit.toLocaleLowerCase() !== baseUnit.toLocaleLowerCase()) {
    const conversion = product.unitConversions.find(
      (c) => c.unit.trim().toLocaleLowerCase() === unit.toLocaleLowerCase(),
    );
    if (!conversion) {
      throw new AppError(
        `Не задан коэффициент для единицы "${unit}" / ${unit} uchun koeffitsiyent topilmadi`,
      );
    }
    if (!Number.isSafeInteger(conversion.factor) || conversion.factor <= 0) {
      throw new AppError("Коэффициент должен быть целым числом больше нуля / Koeffitsiyent butun son bo'lishi kerak");
    }
    factor = conversion.factor;
  }
  return { baseQuantity: toBaseQuantity(input.quantity, factor), baseUnit, factor, unit };
}

export async function addMovementInUnit(input: {
  companyId: string;
  userId: string;
  productId: string;
  type: "IN" | "OUT";
  quantity: number;
  unit: string;
  orderId?: string | null;
  note?: string | null;
  operationId?: string | null;
  source?: "web" | "bot";
}) {
  const amount = await toBaseAmount(input);
  const conversion = `${input.quantity} ${input.unit} = ${amount.baseQuantity} ${amount.baseUnit}`;
  const note = input.note ? `${conversion}. ${input.note}` : conversion;
  return addMovement({
    companyId: input.companyId,
    userId: input.userId,
    productId: input.productId,
    type: input.type,
    quantity: amount.baseQuantity,
    orderId: input.orderId,
    note,
    operationId: input.operationId,
    source: input.source ?? "web",
  });
}
