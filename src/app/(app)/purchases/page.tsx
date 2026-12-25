import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Empty, PageHead, Stat, StatusBadge } from "@/components/ui";
import { PurchaseActions } from "@/components/purchase-actions";
import { fmtMoney, fmtMoneyShort, isLow, purchaseTarget } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function Page() {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].purchases;
  const t = d.copyText;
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
    .sort((a, b) => b.cost - a.cost || a.p.name.localeCompare(b.p.name, locale));

  const total = rows.reduce((sum, r) => sum + r.cost, 0);
  const withoutPrice = rows.filter((r) => !r.p.purchasePrice).length;

  const text = [
    t.header.replace("{company}", company?.name ?? "Складно"),
    "",
    ...rows.map((r, i) =>
      t.line
        .replace("{i}", String(i + 1))
        .replace("{name}", r.p.name)
        .replace("{rec}", String(r.recommended))
        .replace("{unit}", r.p.unit)
        .replace("{qty}", String(r.qty))
        .replace("{available}", String(r.available))
        .replace("{min}", String(r.p.minStock)) +
      (r.p.purchasePrice ? t.linePrice.replace("{price}", String(r.p.purchasePrice)) : ""),
    ),
    "",
    t.total.replace("{count}", String(rows.length)) + (total > 0 ? t.totalSum.replace("{total}", String(total)) : ""),
  ].join("\n");

  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle}>
        <Link href="/products?filter=low" className="btn"><Icon name="box" size={16} /> {d.stockLink}</Link>
      </PageHead>

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <Stat label={d.statPositions} value={rows.length} hint={rows.length ? d.statBelowMin : d.statAllNorms} tone={rows.length ? "warn" : "ok"} icon="alert" />
        <Stat label={d.statSum} value={fmtMoneyShort(total, locale)} hint={total > 0 ? d.statByPrice : d.statSetPrices} icon="chart" />
        <Stat label={d.statNoPrice} value={withoutPrice} hint={withoutPrice ? d.statIncomplete : d.statAllPriced} icon="tag" />
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>{d.toBuyTitle}</h2>
            <p>{d.toBuyLead}</p>
          </div>
        </div>

        {rows.length === 0 ? (
          <Empty
            title={d.emptyTitle}
            text={d.emptyText}
            icon="check"
            action={<Link href="/products" className="btn">{d.openProducts}</Link>}
          />
        ) : (
          <>
            <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
              <table className="table-cards">
                <thead>
                  <tr>
                    <th>{d.thProduct}</th>
                    <th className="right">{d.thStock}</th>
                    <th className="right">{d.thAvailable}</th>
                    <th className="right">{d.thMin}</th>
                    <th className="right">{d.thBuy}</th>
                    <th className="right">{d.thSum}</th>
                    <th>{d.thStatus}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.p.id}>
                      <td data-label={d.thProduct}>
                        <Link href={`/products/${r.p.id}`} className="strong">{r.p.name}</Link>
                        {r.p.code ? <div className="small muted">{r.p.code}</div> : null}
                      </td>
                      <td data-label={d.thStock} className="right num strong" style={{ color: "var(--amber)" }}>{r.qty} {r.p.unit}</td>
                      <td data-label={d.thAvailable} className="right num">{r.available} {r.p.unit}</td>
                      <td data-label={d.thMin} className="right num muted">{r.p.minStock}</td>
                      <td data-label={d.thBuy} className="right"><StatusBadge tone="warn" label={`+${r.recommended} ${r.p.unit}`} icon="alert" /></td>
                      <td data-label={d.thSum} className="right num">{r.p.purchasePrice ? fmtMoney(r.cost, locale) : <span className="muted">—</span>}</td>
                      <td data-label={d.thStatus}>{r.qty === 0 ? <StatusBadge tone="danger" label={d.statusOut} icon="x" /> : <StatusBadge tone="warn" label={d.statusLow} icon="alert" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 16 }}>
              <PurchaseActions text={text} locale={locale} />
              {withoutPrice > 0 ? (
                <p className="small muted" style={{ marginTop: 10 }}>
                  {d.noPriceHint.replace("{count}", String(withoutPrice))}
                </p>
              ) : null}
            </div>
          </>
        )}
      </section>

      <section className="card card-pad" style={{ marginTop: 16 }}>
        <div className="section-title" style={{ margin: "0 0 8px" }}><h2>{d.howTitle}</h2></div>
        <div className="timeline">
          <div className="timeline-row"><span className="timeline-dot" /><div className="small">{d.howText1}</div></div>
          <div className="timeline-row"><span className="timeline-dot" /><div className="small">{d.howText2}</div></div>
          <div className="timeline-row"><span className="timeline-dot" /><div className="small">{d.howText3}</div></div>
        </div>
      </section>
    </>
  );
}
