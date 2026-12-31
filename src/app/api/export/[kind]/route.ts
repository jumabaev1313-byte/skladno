import { prisma } from "@/lib/db";
import { me } from "@/lib/session";
import {
  asPeriod, fmtDate, fmtDateShort, fmtTime, isLow, periodStart, purchaseTarget, toCsv,
} from "@/lib/format";
import { getAvailableStockMap } from "@/lib/reservations";
import { getLocale } from "@/lib/locale";
import { dict } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const u = await me();
  const locale = await getLocale();
  const t = dict[locale].exportCsv;
  const c = dict[locale].common;
  if (!u) return new Response(t.denied, { status: 401 });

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
    const availableMap = await getAvailableStockMap(u.companyId, products.map((p) => p.id));
    rows = [
      [...t.productHeaders],
      ...products.map((p) => {
        const qty = p.stock?.quantity ?? 0;
        const available = availableMap.get(p.id)?.available ?? qty;
        return [
          p.name, p.code ?? "", p.category ?? c.other, p.unit, qty, available, p.minStock,
          p.purchasePrice ?? "", p.salePrice ?? "", qty * (p.purchasePrice ?? 0),
          isLow(qty, p.minStock) ? t.low : t.inStock,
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
    const availableMap = await getAvailableStockMap(u.companyId, products.map((p) => p.id));
    rows = [
      [...t.purchaseHeaders],
      ...products
        .map((p) => {
          const qty = p.stock?.quantity ?? 0;
          const available = availableMap.get(p.id)?.available ?? qty;
          const target = purchaseTarget(p);
          const recommended = Math.max(target - available, 1);
          return { p, qty, available, target, recommended };
        })
        .filter((r) => isLow(r.available, r.p.minStock))
        .map((r) => [
          r.p.name, r.p.code ?? "", r.p.unit, r.qty, r.available, r.p.minStock, r.target,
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
      [...t.orderHeaders],
      ...orders.map((o) => [
        o.number,
        o.clientName,
        fmtDateShort(o.createdAt),
        o.dueDate ? fmtDateShort(o.dueDate) : "",
        c.statusLabel[o.status as keyof typeof c.statusLabel] ?? o.status,
        o._count.movements,
      ]),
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
      [...t.movementHeaders],
      ...list.map((m) => [
        fmtDateShort(m.createdAt), fmtTime(m.createdAt), m.type === "IN" ? c.in : c.out,
        m.product.name, m.product.code ?? "", m.quantity, m.product.unit,
        m.user.name, m.source === "bot" ? c.bot : c.web,
        m.order?.number ?? "", m.order?.clientName ?? "", m.note ?? "",
      ]),
    ];
    name = "dvizheniya";
  } else {
    return new Response(t.unknownReport, { status: 404 });
  }

  // Выгрузка данных: фиксируем, кто и когда выгрузил. userId может быть null,
  // если пользователь удалён — связь настроена с ON DELETE SET NULL.
  await prisma.backupLog.create({ data: { companyId: u.companyId, userId: u.id } });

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
