import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Empty, PageHead, Stat, StatusBadge } from "@/components/ui";
import { PurchaseActions } from "@/components/purchase-actions";
import { fmtMoney, fmtMoneyShort, isLow, purchaseTarget } from "@/lib/format";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function Page() {
  const u = await need();
  const [company, products] = await Promise.all([
    prisma.company.findUnique({ where: { id: u.companyId }, select: { name: true } }),
    prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      include: { stock: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const availableMap = await getAvailableStockMap(u.companyId, products.map((p) => p.id));

  const rows = products
    .map((p) => {
      const qty = p.stock?.quantity ?? 0;
      const available = availableMap.get(p.id)?.available ?? qty;
      const recommended = Math.max(purchaseTarget(p) - available, 1);
      const cost = recommended * (p.purchasePrice ?? 0);
      return { p, qty, available, recommended, cost };
    })
    .filter((r) => isLow(r.available, r.p.minStock))
    .sort((a, b) => b.cost - a.cost || a.p.name.localeCompare(b.p.name));

  const total = rows.reduce((sum, r) => sum + r.cost, 0);
  const withoutPrice = rows.filter((r) => !r.p.purchasePrice).length;

  const text = [
    `Закупка — ${company?.name ?? "Складно"}`,
    "",
    ...rows.map((r, i) =>
      `${i + 1}. ${r.p.name} — ${r.recommended} ${r.p.unit}` +
      ` (остаток ${r.qty}, доступно ${r.available}, минимум ${r.p.minStock})` +
      (r.p.purchasePrice ? `, по ${r.p.purchasePrice} сум` : ""),
    ),
    "",
    `Итого: ${rows.length} поз.` + (total > 0 ? `, примерно ${total} сум` : ""),
  ].join("\n");

  return (
    <>
      <PageHead
        title="Список закупок"
        subtitle="Товары ниже минимума и рекомендуемое количество — до целевого запаса."
      >
        <Link href="/products?filter=low" className="btn"><Icon name="box" size={16} /> Остатки</Link>
      </PageHead>

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <Stat label="Позиций к закупке" value={rows.length} hint={rows.length ? "Ниже минимального остатка" : "Все запасы в норме"} tone={rows.length ? "warn" : "ok"} icon="alert" />
        <Stat label="Сумма закупки" value={fmtMoneyShort(total)} hint={total > 0 ? "По закупочным ценам" : "Укажите цены в товарах"} icon="chart" />
        <Stat label="Без цены" value={withoutPrice} hint={withoutPrice ? "Сумма посчитана не полностью" : "Все позиции с ценой"} icon="tag" />
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Что докупить</h2>
            <p>Рекомендация = целевой запас минус доступный остаток (склад за вычетом резервов). Целевой запас задаётся в карточке товара, по умолчанию — минимум × 2.</p>
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty
            title="Закупки не требуются"
            text="Ни один товар не опустился ниже минимума. Когда остаток упадёт, позиция появится здесь."
            icon="check"
            action={<Link href="/products" className="btn">Открыть товары</Link>}
          />
        ) : (
          <>
            <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
              <table className="table-cards">
                <thead>
                  <tr>
                    <th>Товар</th>
                    <th className="right">Остаток</th>
                    <th className="right">Доступно</th>
                    <th className="right">Минимум</th>
                    <th className="right">Докупить</th>
                    <th className="right">Сумма</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.p.id}>
                      <td data-label="Товар">
                        <Link href={`/products/${r.p.id}`} className="strong">{r.p.name}</Link>
                        {r.p.code ? <div className="small muted">{r.p.code}</div> : null}
                      </td>
                      <td data-label="Остаток" className="right num strong" style={{ color: "var(--amber)" }}>{r.qty} {r.p.unit}</td>
                      <td data-label="Доступно" className="right num">{r.available} {r.p.unit}</td>
                      <td data-label="Минимум" className="right num muted">{r.p.minStock}</td>
                      <td data-label="Докупить" className="right"><StatusBadge tone="warn" label={`+${r.recommended} ${r.p.unit}`} icon="alert" /></td>
                      <td data-label="Сумма" className="right num">{r.p.purchasePrice ? fmtMoney(r.cost) : <span className="muted">—</span>}</td>
                      <td data-label="Статус">{r.qty === 0 ? <StatusBadge tone="danger" label="Закончился" icon="x" /> : <StatusBadge tone="warn" label="Ниже минимума" icon="alert" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 16 }}>
              <PurchaseActions text={text} />
              {withoutPrice > 0 ? (
                <p className="small muted" style={{ marginTop: 10 }}>
                  У {withoutPrice} позиций не указана закупочная цена — сумма закупки посчитана без них. Цену можно добавить в карточке товара.
                </p>
              ) : null}
            </div>
          </>
        )}
      </section>

      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="section-title" style={{ margin: "0 0 8px" }}><h2>Как это работает</h2></div>
        <div className="timeline">
          <div className="timeline-row"><span className="timeline-dot" /><div className="small">Товар попадает в список, когда остаток стал равен минимуму или ниже.</div></div>
          <div className="timeline-row"><span className="timeline-dot" /><div className="small">«Докупить» поднимает доступный остаток до целевого запаса — обычно это минимум × 2.</div></div>
          <div className="timeline-row"><span className="timeline-dot" /><div className="small">Кнопка «Скопировать» собирает текст для поставщика, «Telegram» открывает отправку.</div></div>
        </div>
      </section>
    </>
  );
}
