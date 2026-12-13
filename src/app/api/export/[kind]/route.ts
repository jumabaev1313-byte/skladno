import { prisma } from "@/lib/db";
import { me } from "@/lib/session";
import {
  asPeriod, fmtDate, fmtDateShort, fmtTime, isLow, periodStart, purchaseTarget,
  STATUS_LABEL, toCsv,
} from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const u = await me();
  if (!u) return new Response("Нет доступа", { status: 401 });

  const { kind } = await params;
  const url = new URL(req.url);
  let rows: unknown[][] = [];
  let name = "sklad";

  if (kind === "products") {
    const products = await prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      include: { stock: true },
      orderBy: { name: "asc" },
    });
    rows = [
      ["Наименование", "Код", "Категория", "Ед. изм.", "Остаток", "Минимум", "Закупка", "Продажа", "Стоимость остатка", "Статус"],
      ...products.map((p) => {
        const qty = p.stock?.quantity ?? 0;
        return [
          p.name, p.code ?? "", p.category ?? "Другое", p.unit, qty, p.minStock,
          p.purchasePrice ?? "", p.salePrice ?? "", qty * (p.purchasePrice ?? 0),
          isLow(qty, p.minStock) ? "Ниже минимума" : "В наличии",
        ];
      }),
    ];
    name = "tovary";
  } else if (kind === "purchases") {
    const products = await prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      include: { stock: true },
      orderBy: { name: "asc" },
    });
    rows = [
      ["Наименование", "Код", "Ед. изм.", "Остаток", "Минимум", "Целевой запас", "Докупить", "Цена закупки", "Сумма"],
      ...products
        .map((p) => {
          const qty = p.stock?.quantity ?? 0;
          const target = purchaseTarget(p);
          const recommended = Math.max(target - qty, 1);
          return { p, qty, target, recommended };
        })
        .filter((r) => isLow(r.qty, r.p.minStock))
        .map((r) => [
          r.p.name, r.p.code ?? "", r.p.unit, r.qty, r.p.minStock, r.target,
          r.recommended, r.p.purchasePrice ?? "", r.recommended * (r.p.purchasePrice ?? 0),
        ]),
    ];
    name = "zakupki";
  } else if (kind === "orders") {
    const orders = await prisma.order.findMany({
      where: { companyId: u.companyId },
      include: { _count: { select: { movements: true } } },
      orderBy: { createdAt: "desc" },
    });
    rows = [
      ["Номер", "Клиент", "Дата приёма", "Срок", "Статус", "Движений"],
      ...orders.map((o) => [o.number, o.clientName, fmtDateShort(o.createdAt), o.dueDate ? fmtDateShort(o.dueDate) : "", STATUS_LABEL[o.status] ?? o.status, o._count.movements]),
    ];
    name = "zakazy";
  } else if (kind === "movements") {
    const range = asPeriod(url.searchParams.get("range") ?? undefined);
    const type = url.searchParams.get("type") ?? "";
    const userId = url.searchParams.get("user") ?? "";
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const start = periodStart(range);
    const all = await prisma.movement.findMany({
      where: { companyId: u.companyId, ...(start ? { createdAt: { gte: start } } : {}) },
      include: { product: true, user: true, order: true },
      orderBy: { createdAt: "desc" },
    });
    const list = all.filter((m) =>
      (!type || m.type === type) &&
      (!userId || m.userId === userId) &&
      (!q || m.product.name.toLowerCase().includes(q) || (m.product.code ?? "").toLowerCase().includes(q) || m.user.name.toLowerCase().includes(q))
    );
    rows = [
      ["Дата", "Время", "Тип", "Товар", "Код", "Количество", "Ед. изм.", "Сотрудник", "Источник", "Заказ", "Клиент", "Основание"],
      ...list.map((m) => [
        fmtDateShort(m.createdAt), fmtTime(m.createdAt), m.type === "IN" ? "Приход" : "Расход",
        m.product.name, m.product.code ?? "", m.quantity, m.product.unit,
        m.user.name, m.source === "bot" ? "Бот" : "Веб",
        m.order?.number ?? "", m.order?.clientName ?? "", m.note ?? "",
      ]),
    ];
    name = "dvizheniya";
  } else {
    return new Response("Неизвестный отчёт", { status: 404 });
  }

  const csv = "\uFEFF" + toCsv(rows);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
