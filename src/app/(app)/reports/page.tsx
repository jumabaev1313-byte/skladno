import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { updatePlanAction } from "@/app/actions";
import { Icon } from "@/components/icon";
import { Flash } from "@/components/flash";
import { Empty, Notice, PageHead, Stat, StatusBadge } from "@/components/ui";
import {
  asPeriod, fmtDate, fmtMoney, fmtMoneyShort, isLow, monthStart, movesWord,
  PERIOD_LABEL, periodStart, pos, productsWord, purchaseTarget, str,
} from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: import("@/components/flash").SP }) {
  const u = await need();
  const sp = await searchParams;
  const range = asPeriod(sp.range);
  const start = periodStart(range);

  const [moves, products, company, monthMoves] = await Promise.all([
    prisma.movement.findMany({
      where: { companyId: u.companyId, ...(start ? { createdAt: { gte: start } } : {}) },
      include: { product: true, user: true, order: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.product.findMany({ where: { companyId: u.companyId, isArchived: false }, include: { stock: true }, orderBy: { name: "asc" } }),
    prisma.company.findUnique({ where: { id: u.companyId }, select: { planInMonth: true, planOutMonth: true } }),
    prisma.movement.findMany({
      where: { companyId: u.companyId, createdAt: { gte: monthStart() } },
      select: { type: true, quantity: true, product: { select: { purchasePrice: true } } },
    }),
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

  // План месяца в деньгах. Факт считаем по закупочным ценам товаров.
  const planIn = company?.planInMonth ?? 0;
  const planOut = company?.planOutMonth ?? 0;
  const factIn = monthMoves.filter((m) => m.type === "IN").reduce((sum, m) => sum + m.quantity * (m.product.purchasePrice ?? 0), 0);
  const factOut = monthMoves.filter((m) => m.type === "OUT").reduce((sum, m) => sum + m.quantity * (m.product.purchasePrice ?? 0), 0);
  const unpriced = monthMoves.filter((m) => !m.product.purchasePrice).length;
  const canPlan = u.role === "owner";
  const pct = (fact: number, plan: number) => (plan > 0 ? Math.min(100, Math.round((fact / plan) * 100)) : 0);
  const planDone = planIn > 0 || planOut > 0;

  const href = (p: string) => `/reports?range=${p}`;
  const exportHref = `/api/export/movements?range=${range}`;

  return (
    <>
      <PageHead title="Отчёты" subtitle="Приход, расход и закупки — вся картина за выбранный период.">
        <a className="btn" href={exportHref}><Icon name="download" size={18} /> Экспорт CSV</a>
      </PageHead>

      <Flash sp={Promise.resolve(sp)} />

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

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>План месяца</h2>
            <p>Сколько планируете закупить и списать в этом месяце — в сумах. Факт считается по закупочным ценам товаров.</p>
          </div>
          <div className="right"><StatusBadge tone={planDone ? "info" : "neutral"} label={planDone ? "План задан" : "Плана нет"} icon={planDone ? "check" : "clock"} /></div>
        </div>
        <div className="card-body" style={{ paddingTop: 14 }}>
          <div className="two-col" style={{ gap: 22 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}>
                <span className="strong">Закупки (приход)</span>
                <span><b className="qty-in">{fmtMoneyShort(factIn)}</b> <span className="muted">из {planIn ? fmtMoneyShort(planIn) : "—"}</span></span>
              </div>
              <div className="progress" style={{ marginTop: 8 }}><span style={{ width: `${pct(factIn, planIn)}%` }} /></div>
              <div className="small muted" style={{ marginTop: 6 }}>{planIn > 0 ? `${pct(factIn, planIn)}% плана` : "План не задан"}</div>
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}>
                <span className="strong">Списание (расход)</span>
                <span><b className="qty-out">{fmtMoneyShort(factOut)}</b> <span className="muted">из {planOut ? fmtMoneyShort(planOut) : "—"}</span></span>
              </div>
              <div className="progress" style={{ marginTop: 8 }}><span style={{ width: `${pct(factOut, planOut)}%` }} /></div>
              <div className="small muted" style={{ marginTop: 6 }}>{planOut > 0 ? `${pct(factOut, planOut)}% плана` : "План не задан"}</div>
            </div>
          </div>

          {!planDone ? (
            <Notice tone="warn">План на месяц пока не задан. Укажите ориентир — отчёт покажет, насколько вы к нему приблизились.</Notice>
          ) : null}

          {unpriced > 0 ? (
            <p className="small muted" style={{ marginTop: 12 }}>
              У {movesWord(unpriced)} в этом месяце нет закупочной цены — они не попали в суммы. Цену можно добавить в карточке товара.
            </p>
          ) : null}

          {canPlan ? (
            <form action={updatePlanAction} className="form-row three" style={{ marginTop: 18, alignItems: "end" }}>
              <div className="field">
                <label>План закупок, сум</label>
                <input className="input" name="planIn" inputMode="numeric" defaultValue={planIn || ""} placeholder="10 000 000" />
              </div>
              <div className="field">
                <label>План списания, сум</label>
                <input className="input" name="planOut" inputMode="numeric" defaultValue={planOut || ""} placeholder="6 000 000" />
              </div>
              <div style={{ display: "flex", alignItems: "end" }}>
                <button className="btn btn-soft" style={{ width: "100%" }}>Сохранить план</button>
              </div>
            </form>
          ) : (
            <p className="small muted" style={{ marginTop: 14 }}>План месяца задаёт владелец компании.</p>
          )}
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-head"><div><h2>Что докупить</h2><p>{low.length ? `${productsWord(low.length)} ниже минимального остатка` : "Все запасы в норме"}</p></div>
            <div className="right"><Link href="/products?filter=low" className="btn btn-sm">Открыть</Link></div>
          </div>
          {low.length === 0 ? (
            <Empty title="Закупки не требуются" text="Ни одна позиция не опустилась ниже порога." icon="check" />
          ) : (
            <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
              <table className="compact table-cards">
                <thead><tr><th>Товар</th><th className="right">Остаток</th><th className="right">Минимум</th><th className="right">Докупить</th></tr></thead>
                <tbody>
                  {low.slice(0, 10).map((p) => {
                    const qty = p.stock?.quantity ?? 0;
                    const rec = Math.max(purchaseTarget(p) - qty, 1);
                    return (
                      <tr key={p.id}>
                        <td data-label="Товар"><Link href={`/products/${p.id}`} className="strong">{p.name}</Link></td>
                        <td data-label="Остаток" className="right num strong" style={{ color: "var(--amber)" }}>{qty} {p.unit}</td>
                        <td data-label="Минимум" className="right num muted">{p.minStock}</td>
                        <td data-label="Докупить" className="right"><StatusBadge tone="warn" label={`+${rec} ${p.unit}`} icon="alert" /></td>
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
            <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
              <table className="compact table-cards">
                <thead><tr><th>Сотрудник</th><th className="right">Приходы</th><th className="right">Расходы</th></tr></thead>
                <tbody>
                  {workerRows.map((w) => (
                    <tr key={w.id}>
                      <td data-label="Сотрудник">
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span className="avatar sm">{w.name.charAt(0).toUpperCase()}</span>
                          <span className="strong">{w.name}</span>
                        </div>
                      </td>
                      <td data-label="Приходы" className="right num qty-in">{w.in}</td>
                      <td data-label="Расходы" className="right num qty-out">{w.out}</td>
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
          <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
            <table className="compact table-cards">
              <thead><tr><th>Заказ</th><th>Клиент</th><th className="right">Позиций</th><th className="right">Списано</th></tr></thead>
              <tbody>
                {orderRows.slice(0, 12).map((o) => (
                  <tr key={o.id}>
                    <td data-label="Заказ" className="strong num">№ {o.number}</td>
                    <td data-label="Клиент">{o.client}</td>
                    <td data-label="Позиций" className="right num muted">{o.positions.size}</td>
                    <td data-label="Списано" className="right num">{o.qty}</td>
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
