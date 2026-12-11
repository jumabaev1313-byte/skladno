import { prisma } from "./db";

// Следующий номер берём по максимальному числу среди существующих,
// а не по количеству заказов: так номера не повторяются после ручных правок.
export async function nextOrderNumber(companyId: string) {
  const rows = await prisma.order.findMany({ where: { companyId }, select: { number: true } });
  let max = 0;
  for (const row of rows) {
    const n = Number.parseInt(row.number.replace(/\D/g, ""), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return String(max + 1);
}

export async function orderNumberTaken(companyId: string, number: string, exceptId?: string) {
  const found = await prisma.order.findFirst({
    where: { companyId, number, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  return Boolean(found);
}
