import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { updatePlanAction } from "@/app/actions";
import { Icon } from "@/components/icon";
import { Flash } from "@/components/flash";
import { Empty, Notice, PageHead, Stat, StatusBadge } from "@/components/ui";
import { asPeriod, fmtDate, fmtMoneyShort, isLow, monthStart, periodStart, pluralWord, purchaseTarget, str } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: import("@/components/flash").SP }) {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].reports;
  const c = dict[locale].common;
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
      <PageHead title={d.title} subtitle={d.subtitle}>
        <a className="btn" href={exportHref}><Icon name="download" size={18} /> {c.exportCsv}</a>
      </PageHead>

      <Flash sp={Promise.resolve(sp)} locale={locale} />

      <div className="chips" style={{ marginBottom: 16 }}>
        {(Object.keys(c.period) as (keyof typeof c.period)[]).map((p) => (
          <Link key={p} href={href(p)} className={`chip${range === p ? " active" : ""}`}>{c.period[p]}</Link>
        ))}
      </div>

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <Stat label={d.statIn} value={incoming.length} hint={`${c.period[range].toLowerCase()} · ${d.statInHint}`} icon="arrowDown" tone="ok" />
        <Stat label={d.statOut} value={outgoing.length} hint={`${pluralWord(new Set(outgoing.map((m) => m.productId)).size, c.words.positions, locale)} ${d.statOutHint}`} icon="arrowUp" />
        <Stat label={d.statOrders} value={ordersTouched} hint={d.statOrdersHint} icon="orders" />
        <Stat label={d.statWorkers} value={workers} hint={pluralWord(moves.length, c.words.moves, locale)} icon="users" />
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>{d.planTitle}</h2>
            <p>{d.planLead}</p>
          </div>
          <div className="right"><StatusBadge tone={planDone ? "info" : "neutral"} label={planDone ? d.planSet : d.planNone} icon={planDone ? "check" : "clock"} /></div>
        </div>
        <div className="card-body" style={{ paddingTop: 14 }}>
          <div className="two-col" style={{ gap: 22 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}>
                <span className="strong">{d.purchasesIn}</span>
                <span><b className="qty-in">{fmtMoneyShort(factIn, locale)}</b> <span className="muted">{d.of} {planIn ? fmtMoneyShort(planIn, locale) : "—"}</span></span>
              </div>
              <div className="progress" style={{ marginTop: 8 }}><span style={{ width: `${pct(factIn, planIn)}%` }} /></div>
              <div className="small muted" style={{ marginTop: 6 }}>{planIn > 0 ? `${pct(factIn, planIn)}${d.planPct}` : d.planNotSet}</div>
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}>
                <span className="strong">{d.writeOffOut}</span>
                <span><b className="qty-out">{fmtMoneyShort(factOut, locale)}</b> <span className="muted">{d.of} {planOut ? fmtMoneyShort(planOut, locale) : "—"}</span></span>
              </div>
              <div className="progress" style={{ marginTop: 8 }}><span style={{ width: `${pct(factOut, planOut)}%` }} /></div>
              <div className="small muted" style={{ marginTop: 6 }}>{planOut > 0 ? `${pct(factOut, planOut)}${d.planPct}` : d.planNotSet}</div>
            </div>
          </div>

          {!planDone ? <Notice tone="warn">{d.planNotSetNotice}</Notice> : null}

          {unpriced > 0 ? (
            <p className="small muted" style={{ marginTop: 12 }}>
              {d.unpricedNotice.replace("{count}", pluralWord(unpriced, c.words.moves, locale))}
            </p>
          ) : null}

          {canPlan ? (
            <form action={updatePlanAction} className="form-row three" style={{ marginTop: 18, alignItems: "end" }}>
              <div className="field">
                <label>{d.planInLabel}</label>
                <input className="input" name="planIn" inputMode="numeric" defaultValue={planIn || ""} placeholder="10 000 000" />
              </div>
              <div className="field">
                <label>{d.planOutLabel}</label>
                <input className="input" name="planOut" inputMode="numeric" defaultValue={planOut || ""} placeholder="6 000 000" />
              </div>
              <div style={{ display: "flex", alignItems: "end" }}>
                <button className="btn btn-soft" style={{ width: "100%" }}>{d.savePlan}</button>
              </div>
            </form>
          ) : (
            <p className="small muted" style={{ marginTop: 14 }}>{d.ownerOnlyPlan}</p>
          )}
        </div>
      </section>

      <div className="two-col">
        <section className="card">
          <div className="card-head"><div><h2>{d.toBuyTitle}</h2><p>{low.length ? `${pluralWord(low.length, c.words.products, locale)} ${d.toBuyLead}` : d.allNorms}</p></div>
            <div className="right"><Link href="/products?filter=low" className="btn btn-sm">{c.open}</Link></div>
          </div>
          {low.length === 0 ? (
            <Empty title={d.emptyBuyTitle} text={d.emptyBuyText} icon="check" />
          ) : (
            <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
              <table className="compact table-cards">
                <thead><tr><th>{d.thProduct}</th><th className="right">{d.thStock}</th><th className="right">{d.thMin}</th><th className="right">{d.thBuy}</th></tr></thead>
                <tbody>
                  {low.slice(0, 10).map((p) => {
                    const qty = p.stock?.quantity ?? 0;
                    const rec = Math.max(purchaseTarget(p) - qty, 1);
                    return (
                      <tr key={p.id}>
                        <td data-label={d.thProduct}><Link href={`/products/${p.id}`} className="strong">{p.name}</Link></td>
                        <td data-label={d.thStock} className="right num strong" style={{ color: "var(--amber)" }}>{qty} {p.unit}</td>
                        <td data-label={d.thMin} className="right num muted">{p.minStock}</td>
                        <td data-label={d.thBuy} className="right"><StatusBadge tone="warn" label={`+${rec} ${p.unit}`} icon="alert" /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head"><div><h2>{d.byStaffTitle}</h2><p>{d.byStaffLead}</p></div></div>
          {workerRows.length === 0 ? (
            <Empty title={d.emptyDataTitle} text={d.emptyDataText} icon="users" />
          ) : (
            <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
              <table className="compact table-cards">
                <thead><tr><th>{d.thEmployee}</th><th className="right">{d.thIn}</th><th className="right">{d.thOut}</th></tr></thead>
                <tbody>
                  {workerRows.map((w) => (
                    <tr key={w.id}>
                      <td data-label={d.thEmployee}>
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span className="avatar sm">{w.name.charAt(0).toUpperCase()}</span>
                          <span className="strong">{w.name}</span>
                        </div>
                      </td>
                      <td data-label={d.thIn} className="right num qty-in">{w.in}</td>
                      <td data-label={d.thOut} className="right num qty-out">{w.out}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div><h2>{d.byOrderTitle}</h2><p>{d.byOrderLead}</p></div>
          <div className="right"><Link href="/orders" className="btn btn-sm">{d.allOrders}</Link></div>
        </div>
        {orderRows.length === 0 ? (
          <Empty title={d.emptyOrderTitle} text={d.emptyOrderText} icon="orders" />
        ) : (
          <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
            <table className="compact table-cards">
              <thead><tr><th>{d.thOrder}</th><th>{d.thClient}</th><th className="right">{d.thPositions}</th><th className="right">{d.thIssued}</th></tr></thead>
              <tbody>
                {orderRows.slice(0, 12).map((o) => (
                  <tr key={o.id}>
                    <td data-label={d.thOrder} className="strong num">№ {o.number}</td>
                    <td data-label={d.thClient}>{o.client}</td>
                    <td data-label={d.thPositions} className="right num muted">{o.positions.size}</td>
                    <td data-label={d.thIssued} className="right num">{o.qty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="section-title" style={{ margin: "0 0 8px" }}><h2>{d.periodTitle}</h2></div>
        <p className="small muted">
          {start ? d.periodFromTo.replace("{from}", fmtDate(start, locale)) : d.allTime} · {d.accounted.replace("{count}", pluralWord(moves.length, c.words.moves, locale))}. {d.exportHint}
        </p>
      </section>
    </>
  );
}
