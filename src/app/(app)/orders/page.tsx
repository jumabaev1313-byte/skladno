import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { addOrderAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, PageHead, StatusBadge } from "@/components/ui";
import { STATUS_TONE, fmtDate, pluralWord, str } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { nextOrderNumber } from "@/lib/orders";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].orders;
  const c = dict[locale].common;
  const tabs = [
    { key: "active", label: d.tabs.active },
    { key: "shipped", label: d.tabs.shipped },
    { key: "cancelled", label: d.tabs.cancelled },
  ];
  const statusLabel = (s: string) => c.statusLabel[s as keyof typeof c.statusLabel] ?? s;
  const sp = await searchParams;
  const tab = str(sp.tab) || "active";
  const q = str(sp.q).trim().toLowerCase();

  const [counts, orders] = await Promise.all([
    prisma.order.groupBy({ by: ["status"], where: { companyId: u.companyId }, _count: true }),
    prisma.order.findMany({
      where: {
        companyId: u.companyId,
        ...(tab === "active" ? { status: { in: ["in_work", "ready"] } } : tab === "shipped" ? { status: "shipped" } : { status: "cancelled" }),
      },
      include: { _count: { select: { movements: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const cnt = (s: string) => counts.find((x) => x.status === s)?._count ?? 0;
  const activeCount = cnt("in_work") + cnt("ready");
  const tabCount: Record<string, number> = { active: activeCount, shipped: cnt("shipped"), cancelled: cnt("cancelled") };
  const list = q ? orders.filter((o) => o.number.toLowerCase().includes(q) || o.clientName.toLowerCase().includes(q)) : orders;
  const nextNumber = await nextOrderNumber(u.companyId);

  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle}>
        <a href="#new-order" className="btn btn-soft"><Icon name="plus" size={18} /> {d.newOrder}</a>
      </PageHead>

      <Flash sp={searchParams} locale={locale} />

      <section className="card">
        <div className="card-head" style={{ paddingBottom: 0, flexWrap: "wrap" }}>
          <div className="tabs" style={{ flex: 1 }}>
            {tabs.map((t) => (
              <Link key={t.key} href={`/orders?tab=${t.key}`} className={`tab${tab === t.key ? " active" : ""}`}>
                {t.label} <span className="count">{tabCount[t.key]}</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="card-head" style={{ paddingTop: 14, paddingBottom: 14 }}>
          <form method="get" action="/orders" className="filters" style={{ flex: 1 }}>
            <input type="hidden" name="tab" value={tab} />
            <div className="search-box grow">
              <Icon name="search" size={16} className="ico" />
              <input className="input" name="q" defaultValue={q} placeholder={d.searchPlaceholder} />
            </div>
            <button className="btn">{c.search}</button>
            {q && <Link href={`/orders?tab=${tab}`} className="btn btn-ghost">{c.reset}</Link>}
          </form>
        </div>

        {list.length === 0 ? (
          <Empty
            title={tab === "active" ? d.emptyActiveTitle : d.emptyOtherTitle}
            text={tab === "active" ? d.emptyActiveText : d.emptyOtherText}
            icon="orders"
            action={tab === "active" ? <a href="#new-order" className="btn btn-soft">{d.newOrder}</a> : undefined}
          />
        ) : (
          <>
            <div className="table-wrap cards-mobile">
              <table className="table-cards">
                <thead>
                  <tr><th>{d.thNo}</th><th>{d.thClient}</th><th>{d.thCreated}</th><th>{d.thDue}</th><th>{d.thStatus}</th><th className="right">{d.thMaterials}</th><th /></tr>
                </thead>
                <tbody>
                  {list.map((o) => (
                    <tr key={o.id} className="clickable">
                      <td data-label={d.thNo} className="num strong">{o.number}</td>
                      <td data-label={d.thClient}>{o.clientName}</td>
                      <td data-label={d.thCreated} className="muted num nowrap">{fmtDate(o.createdAt, locale)}</td>
                      <td data-label={d.thDue} className="muted num nowrap">{o.dueDate ? fmtDate(o.dueDate, locale) : "—"}</td>
                      <td data-label={d.thStatus}><StatusBadge tone={STATUS_TONE[o.status]} label={statusLabel(o.status)} icon={o.status === "done" ? "check" : o.status === "canceled" ? "x" : o.status === "in_work" ? "clock" : "tag"} /></td>
                      <td data-label={d.thMaterials} className="right num muted">{o._count.movements}</td>
                      <td data-label={d.thAction} className="right"><Link href={`/orders/${o.id}`} className="btn btn-sm">{d.open}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 12, paddingBottom: 14 }}>
              <span className="small muted">{c.shown} {list.length} {c.of} {pluralWord(orders.length, c.words.orders, locale)}</span>
            </div>
          </>
        )}
      </section>

      <details className="panel" id="new-order" style={{ marginTop: 16 }}>
        <summary><Icon name="plus" size={16} /> <span className="chev">▶</span> {d.panelTitle}</summary>
        <div className="panel-body">
          <form action={addOrderAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label>{d.numberLabel}</label>
                <input className="input" name="number" placeholder={nextNumber} defaultValue={nextNumber} />
              </div>
              <div className="field">
                <label>{d.clientLabel}</label>
                <input className="input" name="clientName" placeholder={d.clientPlaceholder} required />
              </div>
              <div className="field">
                <label>{d.dueLabel}</label>
                <input className="input" name="dueDate" type="date" />
              </div>
            </div>
            <div className="notice" style={{ maxWidth: 640 }}>
              <Icon name="alert" size={16} className="ico" />
              <div>{d.notice}</div>
            </div>
            <div><button className="btn btn-soft" type="submit">{d.create}</button></div>
          </form>
        </div>
      </details>
    </>
  );
}
