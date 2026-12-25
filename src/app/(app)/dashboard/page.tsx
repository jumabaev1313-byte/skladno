import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Badge, Empty, PageHead, Stat } from "@/components/ui";
import { dict, STATUS_LABEL_UZ } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import {
  STATUS_LABEL, STATUS_TONE, fmtDate, fmtMoneyShort, fmtTime, isLow, movesWord,
  ordersWord, plural, todayTitle,
} from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Home() {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].dashboard;
  const c = dict[locale].common;
  const w = (n: number, forms: readonly [string, string, string]) => (locale === "uz" ? forms[0] : plural(n, forms));
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const [products, orders, recent, today, lowAll, receipts, telegramUsers] = await Promise.all([
    prisma.product.findMany({ where: { companyId: u.companyId, isArchived: false }, include: { stock: true }, orderBy: { name: "asc" } }),
    prisma.order.findMany({
      where: { companyId: u.companyId, status: { in: ["in_work", "ready"] } },
      orderBy: { createdAt: "desc" },
      take: 4,
      include: { _count: { select: { movements: true } } },
    }),
    prisma.movement.findMany({
      where: { companyId: u.companyId },
      include: { product: true, user: true, order: true },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.movement.findMany({ where: { companyId: u.companyId, createdAt: { gte: start } }, select: { type: true } }),
    prisma.product.findMany({ where: { companyId: u.companyId, isArchived: false }, include: { stock: true } }),
    prisma.movement.count({ where: { companyId: u.companyId, type: "IN" } }),
    prisma.user.count({ where: { companyId: u.companyId, telegramLinks: { some: { isActive: true } } } }),
  ]);

  const categories = new Set(products.map((p) => p.category || d.other)).size;
  const low = lowAll.filter((p) => isLow(p.stock?.quantity ?? 0, p.minStock));
  const activeCount = await prisma.order.count({ where: { companyId: u.companyId, status: { in: ["in_work", "ready"] } } });
  const inToday = today.filter((m) => m.type === "IN").length;
  const outToday = today.filter((m) => m.type === "OUT").length;
  const botUrl = process.env.NEXT_PUBLIC_BOT_URL || "/help";
  const external = botUrl.startsWith("http");
  const stockValue = products.reduce((sum, p) => sum + (p.stock?.quantity ?? 0) * (p.purchasePrice ?? 0), 0);
  const priced = products.filter((p) => (p.stock?.quantity ?? 0) > 0 && p.purchasePrice).length;

  const onboarding = [
    { done: products.length > 0, title: d.step1, text: d.step1Text, href: "/products#add" },
    { done: telegramUsers > 0, title: d.step2, text: d.step2Text, href: "/settings#telegram" },
    { done: receipts > 0, title: d.step3, text: d.step3Text, href: "/new?type=in" },
  ];
  const doneSteps = onboarding.filter((s) => s.done).length;
  const showOnboarding = u.role !== "viewer" && doneSteps < onboarding.length;

  return (
    <>
      <PageHead
        title={d.title}
        subtitle={<>{todayTitle(new Date(), locale)} · {d.subtitleSuffix}</>}
      >
        <Link href="/movements" className="btn">{d.allMovements} <Icon name="chevronRight" size={15} /></Link>
      </PageHead>

      {showOnboarding ? (
        <section className="card card-pad onboard" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
            <span className="list-ico in"><Icon name="sparkles" size={17} /></span>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h2 style={{ fontSize: 16 }}>{d.setupTitle}</h2>
              <p className="small muted" style={{ marginTop: 4 }}>
                {d.setupText}
              </p>
            </div>
            <Badge tone="info">{doneSteps} {d.of} {onboarding.length}</Badge>
          </div>
          <div className="onboard-steps">
            {onboarding.map((s, i) => (
              <Link key={s.title} href={s.href} className={`onboard-step${s.done ? " done" : ""}`}>
                <span className="mark">{s.done ? <Icon name="check" size={14} /> : i + 1}</span>
                <span style={{ flex: 1 }}>
                  <b>{s.title}</b>
                  <small>{s.done ? d.done : s.text}</small>
                </span>
                {!s.done ? <Icon name="chevronRight" size={15} className="ico" style={{ color: "var(--muted-2)", marginTop: 3 }} /> : null}
              </Link>
            ))}
          </div>
          <div className="progress" style={{ marginTop: 14 }}>
            <span style={{ width: `${(doneSteps / onboarding.length) * 100}%` }} />
          </div>
        </section>
      ) : null}

      <div className="grid stats">
        <Stat
          label={d.statProducts}
          value={products.length}
          hint={`${d.inCategories} ${categories} ${w(categories, d.categories)}`}
          icon="box"
        />
        <Stat
          label={d.statLow}
          value={low.length}
          hint={low.length ? d.needPurchase : d.allNorms}
          tone="warn"
          icon="alert"
        />
        <Stat
          label={d.statMovements}
          value={today.length}
          hint={`${inToday} ${w(inToday, d.receipts)} · ${outToday} ${w(outToday, d.issues)}`}
          icon="swap"
        />
        <Stat
          label={d.statValue}
          value={fmtMoneyShort(stockValue, locale)}
          hint={stockValue > 0 ? `${priced} ${w(priced, d.positionsWithPrice)} ${d.withPrice}` : d.setPrices}
          icon="tag"
        />
      </div>

      <div className="two-col" style={{ marginTop: 16 }}>
        <div className="grid">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.restockTitle}</h2>
                <p>
                  {low.length
                    ? `${low.length} ${w(low.length, d.productsWord)} ${d.restockLead}`
                    : d.restockOk}
                </p>
              </div>
              <div className="right"><Link href="/products?filter=low" className="btn btn-sm">{d.allStock}</Link></div>
            </div>
            <div className="card-body" style={{ paddingTop: 14 }}>
              {low.length === 0 ? (
                <Empty title={d.noLowTitle} text={d.noLowText} icon="check" />
              ) : (
                <div className="list" style={{ border: "1px solid var(--line)", borderRadius: 12, overflow: "hidden" }}>
                  {low.slice(0, 4).map((p) => {
                    const q = p.stock?.quantity ?? 0;
                    const ratio = Math.max(4, Math.min(100, Math.round((q / Math.max(p.minStock, 1)) * 100)));
                    return (
                      <Link key={p.id} href={`/products/${p.id}`} className="list-row">
                        <span className="list-ico out"><Icon name="alert" size={17} /></span>
                        <span className="list-main">
                          <b>{p.name}</b>
                          <small>{d.min} {p.minStock} {p.unit}</small>
                          <span className="progress warn" style={{ marginTop: 7 }}><span style={{ width: `${ratio}%` }} /></span>
                        </span>
                        <span className="list-side">
                          <b style={{ color: "var(--amber)" }}>{q} {p.unit}</b>
                          <small>{q === 0 ? d.outOfStock : d.left}</small>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.recentTitle}</h2>
                <p>{d.recentLead}</p>
              </div>
              <div className="right"><Link href="/movements" className="btn btn-sm">{d.journal}</Link></div>
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {recent.length === 0 ? (
                <Empty title={d.noMovesTitle} text={d.noMovesText} icon="swap" />
              ) : (
                recent.map((m) => (
                  <div key={m.id} className="list-row">
                    <span className={`list-ico ${m.type === "IN" ? "in" : "out"}`}>
                      <Icon name={m.type === "IN" ? "arrowDown" : "arrowUp"} size={17} />
                    </span>
                    <span className="list-main">
                      <b>{m.product.name}</b>
                      <small>
                        {m.order ? `${d.orderLabel} ${m.order.number} · ${m.user.name}` : `${m.type === "IN" ? d.in : d.out} · ${m.user.name}`}
                      </small>
                    </span>
                    <span className="list-side">
                      <b className={m.type === "IN" ? "qty-in" : "qty-out"}>
                        {m.type === "IN" ? "+" : "−"}{m.quantity} {m.product.unit}
                      </b>
                      <small>{fmtTime(m.createdAt, locale)}</small>
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="grid">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.ordersTitle}</h2>
                <p>{locale === "uz" ? `${activeCount} ${d.ordersWord[0]} · ${d.ordersLead}` : `${ordersWord(activeCount)} · ${d.ordersLead}`}</p>
              </div>
              <div className="right"><Link href="/orders" className="btn btn-sm">{d.allOrders}</Link></div>
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {orders.length === 0 ? (
                <Empty title={d.noOrdersTitle} text={d.noOrdersText} icon="orders" action={<Link href="/orders" className="btn btn-sm btn-soft">{d.createOrder}</Link>} />
              ) : (
                orders.map((o) => (
                  <Link key={o.id} href={`/orders/${o.id}`} className="list-row">
                    <span className="list-ico"><Icon name="orders" size={17} /></span>
                    <span className="list-main">
                      <b>№ {o.number} · {o.clientName}</b>
                      <small>{o.dueDate ? `${d.due} ${fmtDate(o.dueDate, locale)}` : d.noDue} · {locale === "uz" ? `${o._count.movements} ${d.movesWord[0]}` : movesWord(o._count.movements)}</small>
                    </span>
                    <span className="list-side">
                      <Badge tone={STATUS_TONE[o.status]}>{(locale === "uz" ? STATUS_LABEL_UZ[o.status] : null) ?? STATUS_LABEL[o.status] ?? o.status}</Badge>
                    </span>
                  </Link>
                ))
              )}
            </div>
          </section>

          <section className="card promo" style={{ padding: 22 }}>
            <span className="list-ico" style={{ background: "rgba(255,255,255,.14)", color: "#fff", marginBottom: 14 }}>
              <Icon name="send" size={18} />
            </span>
            <h3>{d.telegramTitle}</h3>
            <p>{d.telegramLead}</p>
            <a className="btn" href={botUrl} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
              {d.openBot} <Icon name="chevronRight" size={15} />
            </a>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}>
              <h2>{d.todayTitle}</h2>
            </div>
            <div className="kv">
              <dt>{d.receiptsLabel}</dt><dd>{inToday}</dd>
              <dt>{d.issuesLabel}</dt><dd>{outToday}</dd>
              <dt>{d.totalMoves}</dt><dd>{today.length}</dd>
              <dt>{d.belowThreshold}</dt><dd><Badge tone={low.length ? "warn" : "success"}>{low.length}</Badge></dd>
              <dt>{d.stockValue}</dt><dd>{fmtMoneyShort(stockValue, locale)}</dd>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
