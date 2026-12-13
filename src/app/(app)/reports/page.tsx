import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Badge, Empty, PageHead, Stat } from "@/components/ui";
import { asPeriod, fmtDate, isLow, movesWord, PERIOD_LABEL, periodStart, pos, productsWord, str } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: import("@/components/flash").SP }) {
  const u = await need();
  const sp = await searchParams;
  const range = asPeriod(sp.range);
  const start = periodStart(range);

  const [moves, products] = await Promise.all([
    prisma.movement.findMany({
      where: { companyId: u.companyId, ...(start ? { createdAt: { gte: start } } : {}) },
      include: { product: true, user: true, order: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.product.findMany({ where: { companyId: u.companyId, isArchived: false }, include: { stock: true }, orderBy: { name: "asc" } }),
  ]);

  const incoming = moves.filter((m) => m.type === "IN");
  const outgoing = moves.filter((m) => m.type === "OUT");
  const ordersTouched = new Set(outgoing.map((m) => m.orderId).filter(Boolean)).size;
  const workers = new Set(moves.map((m) => m.userId)).size;

  const byUser = new Map<string, { id: string; name: string; in: number; out: number }>();
  for (const m of moves) {
    const key = m.userId;
    const row = byUser.get(key) ?? { id: m.userId, name: m.user.name, in: 0, out: 0 };
    if (m.type === "IN") row.in += 1; else row.out += 1;
    byUser.set(key, row);
  }
  const workerRows = [...byUser.values()].sort((a, b) => b.in + b.out - (a.in + a.out));

  const byOrder = new Map<string, { id: string; number: string; client: string; qty: number; positions: Set<string> }>();
  for (const m of outgoing) {
    if (!m.order) continue;
    const row = byOrder.get(m.orderId!) ?? { id: m.orderId!, number: m.order.number, client: m.order.clientName, qty: 0, positions: new Set<string>() };
    row.qty += m.quantity;
    row.positions.add(m.productId);
    byOrder.set(m.orderId!, row);
  }
  const orderRows = [...byOrder.values()].sort((a, b) => b.qty - a.qty);

  const low = products.filter((p) => isLow(p.stock?.quantity ?? 0, p.minStock));

  const href = (p: string) => `/reports?range=${p}`;
  const exportHref = `/api/export/movements?range=${range}`;

  return (
    <>
      <PageHead title="Отчёты" subtitle="Приход, расход и закупки — вся картина за выбранный период.">
        <a className="btn" href={exportHref}><Icon name="download" size={16} /> Экспорт</a>
      </PageHead>

      <div className="chips" style={{ marginBottom: 16 }}>
        {(Object.keys(PERIOD_LABEL) as (keyof typeof PERIOD_LABEL)[]).map((p) => (
          <Link key={p} href={href(p)} className={`chip${range === p ? " active" : ""}`}>{PERIOD_LABEL[p]}</Link>
        ))}
      </div>

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <Stat label="Приходы" value={incoming.length} hint={`${PERIOD_LABEL[range].toLowerCase()} · поступления`} icon="arrowDown" tone="ok" />
        <Stat label="Расходы" value={outgoing.length} hint={`${pos(new Set(outgoing.map((m) => m.productId)).size)} в обороте`} icon="arrowUp" />
        <Stat label="Заказов с расходом" value={ordersTouched} hint="Материалы привязаны к заказам" icon="orders" />
        <Stat label="Сотрудников" value={workers} hint={movesWord(moves.length)} icon="users" />
      </div>

      <div className="two-col">
        <section className="card">
          <div className="card-head"><div><h2>Что докупить</h2><p>{low.length ? `${productsWord(low.length)} ниже минимального остатка` : "Все запасы в норме"}</p></div>
            <div className="right"><Link href="/products?filter=low" className="btn btn-sm">Открыть</Link></div>
          </div>
          {low.length === 0 ? (
            <Empty title="Закупки не требуются" text="Ни одна позиция не опустилась ниже порога." icon="check" />
          ) : (
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="compact">
                <thead><tr><th>Товар</th><th className="right">Остаток</th><th className="right">Минимум</th><th className="right">Докупить</th></tr></thead>
                <tbody>
                  {low.slice(0, 10).map((p) => {
                    const qty = p.stock?.quantity ?? 0;
                    const rec = Math.max(p.minStock * 2 - qty, p.minStock - qty, 1);
                    return (
                      <tr key={p.id}>
                        <td><Link href={`/products/${p.id}`} className="strong">{p.name}</Link></td>
                        <td className="right num strong" style={{ color: "var(--amber)" }}>{qty} {p.unit}</td>
                        <td className="right num muted">{p.minStock}</td>
                        <td className="right"><Badge tone="warn">+{rec} {p.unit}</Badge></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head"><div><h2>По сотрудникам</h2><p>Кто сколько движений оформил.</p></div></div>
          {workerRows.length === 0 ? (
            <Empty title="Данных нет" text="За выбранный период движений не было." icon="users" />
          ) : (
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="compact">
                <thead><tr><th>Сотрудник</th><th className="right">Приходы</th><th className="right">Расходы</th></tr></thead>
                <tbody>
                  {workerRows.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span className="avatar sm">{w.name.charAt(0).toUpperCase()}</span>
                          <span className="strong">{w.name}</span>
                        </div>
                      </td>
                      <td className="right num qty-in">{w.in}</td>
                      <td className="right num qty-out">{w.out}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div><h2>Расход по заказам</h2><p>Сколько материалов ушло на каждый заказ за период.</p></div>
          <div className="right"><Link href="/orders" className="btn btn-sm">Все заказы</Link></div>
        </div>
        {orderRows.length === 0 ? (
          <Empty title="Расхода по заказам нет" text="Спишите материалы на заказ — и здесь появится итог." icon="orders" />
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="compact">
              <thead><tr><th>Заказ</th><th>Клиент</th><th className="right">Позиций</th><th className="right">Списано</th></tr></thead>
              <tbody>
                {orderRows.slice(0, 12).map((o) => (
                  <tr key={o.id}>
                    <td className="strong num">№ {o.number}</td>
                    <td>{o.client}</td>
                    <td className="right num muted">{o.positions.size}</td>
                    <td className="right num">{o.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="section-title" style={{ margin: "0 0 8px" }}><h2>Период</h2></div>
        <p className="small muted">
          {start ? `С ${fmtDate(start)} по сегодня` : "Всё время"} · учтено {movesWord(moves.length)}. Экспорт выгружает журнал движений в CSV, который открывается в Excel.
        </p>
      </section>
    </>
  );
}
