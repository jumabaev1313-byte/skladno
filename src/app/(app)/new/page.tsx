import { randomUUID } from "node:crypto";
import { unstable_noStore as noStore } from "next/cache";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { issueAction, receiptAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Notice, PageHead } from "@/components/ui";
import { REASONS, str } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  // Форма не должна попадать в кэш: иначе повтор открытой страницы прислал бы
  // уже использованный ключ и операция выглядела бы как дубль.
  noStore();
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].newOp;
  const c = dict[locale].common;
  // Новый ключ на каждое отображение формы, в том числе после успешной записи
  // (после redirect страница рендерится заново).
  const operationId = randomUUID();
  const sp = await searchParams;
  const type = str(sp.type) === "in" ? "in" : "out";

  const [products, orders] = await Promise.all([
    prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      include: { stock: true, unitConversions: { orderBy: { unit: "asc" } } },
      orderBy: { name: "asc" },
    }),
    type === "out"
      ? prisma.order.findMany({ where: { companyId: u.companyId, status: { in: ["in_work", "ready"] } }, orderBy: { createdAt: "desc" } })
      : Promise.resolve([]),
  ]);
  const availableMap = await getAvailableStockMap(u.companyId, products.map((p) => p.id));

  const canReceive = u.role === "owner" || u.role === "warehouse";
  const blocked = type === "in" && !canReceive;

  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle} />

      <div className="tabs" style={{ marginBottom: 18 }}>
        <Link href="/new?type=in" className={`tab${type === "in" ? " active" : ""}`}><Icon name="arrowDown" size={15} /> {d.tabIn}</Link>
        <Link href="/new?type=out" className={`tab${type === "out" ? " active" : ""}`}><Icon name="arrowUp" size={15} /> {d.tabOut}</Link>
      </div>

      <Flash sp={searchParams} locale={locale} />

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{type === "in" ? d.headIn : d.headOut}</h2>
              <p>{type === "in" ? d.headInText : d.headOutText}</p>
            </div>
          </div>
          <div className="card-body">
            {blocked ? (
              <Notice tone="warn">{d.blockedNotice}</Notice>
            ) : products.length === 0 ? (
              <Notice tone="warn">{d.noProductsNoticeBefore} <Link href="/products" style={{ textDecoration: "underline" }}>{d.noProductsNoticeLink}</Link>.</Notice>
            ) : (
              <form action={type === "in" ? receiptAction : issueAction} className="form">
                <input type="hidden" name="operationId" value={operationId} />
                <div className="field">
                  <label>{d.productLabel}</label>
                  <select className="select" name="productId" required defaultValue="">
                    <option value="" disabled>{d.selectProduct}</option>
                    {products.map((p) => {
                      const base = p.baseUnit || p.unit || (locale === "uz" ? "dona" : "шт.");
                      const free = availableMap.get(p.id)?.available ?? (p.stock?.quantity ?? 0);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} — {d.free} {free} {base}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {type === "out" && (
                  <div className="form-row">
                    <div className="field">
                      <label>{d.orderLabel}</label>
                      <select className="select" name="orderId" defaultValue="">
                        <option value="">{d.noOrder}</option>
                        {orders.map((o) => <option key={o.id} value={o.id}>№ {o.number} — {o.clientName}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>{d.basisLabel}</label>
                      <select className="select" name="reason" defaultValue={REASONS[0]}>
                        {REASONS.map((r, i) => <option key={r} value={r}>{c.reasons[i]}</option>)}
                      </select>
                    </div>
                  </div>
                )}

                <div className="form-row">
                  <div className="field">
                    <label>{d.qtyLabel}</label>
                    <input className="input" name="quantity" type="number" min="1" step="1" placeholder={d.qtyPlaceholder} required />
                  </div>
                  <div className="field">
                    <label>{d.unitLabel}</label>
                    <select className="select" name="unit" defaultValue={products[0]?.baseUnit || products[0]?.unit || (locale === "uz" ? "dona" : "шт.")}>
                      {Array.from(new Set(products.flatMap((p) => [p.baseUnit || p.unit || (locale === "uz" ? "dona" : "шт."), ...p.unitConversions.map((c) => c.unit)]))).map((unit) => (
                        <option key={unit} value={unit}>{unit}</option>
                      ))}
                    </select>
                    <div className="field-hint">{d.unitHint}</div>
                  </div>
                </div>
                <div className="field">
                  <label>{type === "in" ? d.noteInLabel : d.noteOutLabel}</label>
                  <input className="input" name="note" placeholder={type === "in" ? d.noteInPlaceholder : d.noteOutPlaceholder} />
                </div>

                <Notice icon="alert">
                  {type === "in" ? d.noticeIn : d.noticeOut}
                </Notice>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button className="btn btn-primary btn-lg" type="submit">
                    <Icon name={type === "in" ? "arrowDown" : "arrowUp"} size={17} />
                    {type === "in" ? d.submitIn : d.submitOut}
                  </button>
                  <Link href="/dashboard" className="btn btn-lg">{c.cancel}</Link>
                </div>
              </form>
            )}
          </div>
        </section>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 12px" }}><h2>{d.whatHappensTitle}</h2></div>
            <div className="timeline">
              <div className="timeline-row"><span className="timeline-dot" /><div className="small">{d.timeline1}</div></div>
              <div className="timeline-row"><span className="timeline-dot" /><div className="small">{d.timeline2}</div></div>
              <div className="timeline-row"><span className="timeline-dot" /><div className="small">{d.timeline3}</div></div>
            </div>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 8px" }}><h2>{d.telegramTitle}</h2></div>
            <p className="small muted">{d.telegramText}</p>
            <div style={{ marginTop: 12 }}>
              <a className="btn btn-soft" href={process.env.NEXT_PUBLIC_BOT_URL || "/help"}><Icon name="send" size={15} /> {c.openBot}</a>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
