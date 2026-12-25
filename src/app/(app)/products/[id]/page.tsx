import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { archiveProductAction, updateProductAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { fmtDateTime, fmtMoney, isLow, pluralWord } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].product;
  const c = dict[locale].common;
  const p = await prisma.product.findFirst({
    where: { id, companyId: u.companyId },
    include: {
      stock: true,
      unitConversions: { orderBy: { unit: "asc" } },
      movements: { include: { user: true, order: true }, orderBy: { createdAt: "desc" }, take: 8 },
    },
  });
  if (!p) notFound();

  const totals = await prisma.movement.groupBy({
    by: ["type"],
    where: { companyId: u.companyId, productId: p.id },
    _sum: { quantity: true },
    _count: true,
  });
  const income = totals.find((x) => x.type === "IN");
  const outcome = totals.find((x) => x.type === "OUT");
  const qty = p.stock?.quantity ?? 0;
  const low = isLow(qty, p.minStock) && !p.isArchived;
  const canEdit = u.role === "owner" || u.role === "warehouse";

  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <Link href="/products" className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} /> {d.back}
        </Link>
      </div>
      <PageHead title={p.name} subtitle={p.category ? `${d.categoryPrefix} ${p.category}` : d.noCategory}>
        <Link href={`/movements?q=${encodeURIComponent(p.name)}`} className="btn">{d.movementsLink}</Link>
      </PageHead>

      <Flash sp={searchParams} locale={locale} />

      <div className="two-col">
        <div className="grid">
          <section className="card card-pad">
            <div className="product-card-top">
              <span className="product-emoji"><Icon name={p.isArchived ? "archive" : "box"} size={26} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {p.isArchived ? (
                    <StatusBadge tone="neutral" label={d.statusArchived} icon="archive" />
                  ) : low ? (
                    <StatusBadge tone="warn" label={d.statusLow} />
                  ) : (
                    <StatusBadge tone="success" label={d.statusInStock} />
                  )}
                  {p.code ? <StatusBadge tone="info" label={`${d.codePrefix} ${p.code}`} icon="tag" /> : null}
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 12, marginTop: 14 }}>
                  <div className="big-number" style={low ? { color: "var(--amber)" } : p.isArchived ? { color: "var(--muted)" } : undefined}>{qty}</div>
                  <div className="muted" style={{ paddingBottom: 4 }}>{p.unit} {c.inStock}</div>
                </div>
                {p.isArchived ? (
                  <Notice icon="archive">{d.archivedNotice}</Notice>
                ) : low ? (
                  <div className="notice warn" style={{ marginTop: 14 }}>
                    <Icon name="alert" size={16} className="ico" />
                    <div>{d.lowNotice.replace("{min}", String(p.minStock)).replace("{unit}", p.unit)}</div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>{d.recentTitle}</h2><p>{d.recentLead}</p></div></div>
            {p.movements.length === 0 ? (
              <Empty title={d.emptyTitle} text={d.emptyText} icon="swap" />
            ) : (
              <div className="table-wrap cards-mobile">
                <table className="compact table-cards">
                  <thead><tr><th>{d.thWhen}</th><th>{d.thType}</th><th>{d.thQty}</th><th>{d.thEmployee}</th><th>{d.thOrder}</th></tr></thead>
                  <tbody>
                    {p.movements.map((m) => (
                      <tr key={m.id}>
                        <td data-label={d.thWhen} className="muted num nowrap">{fmtDateTime(m.createdAt, locale)}</td>
                        <td data-label={d.thType}>{m.type === "IN" ? <StatusBadge tone="success" label={c.in} icon="arrowDown" /> : <StatusBadge tone="danger" label={c.out} icon="arrowUp" />}</td>
                        <td data-label={d.thQty} className={`num strong ${m.type === "IN" ? "qty-in" : "qty-out"}`}>{m.type === "IN" ? "+" : "−"}{m.quantity} {p.unit}</td>
                        <td data-label={d.thEmployee}>{m.user.name}</td>
                        <td data-label={d.thOrder} className="muted">{m.order ? `№ ${m.order.number}` : m.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 14px" }}><h2>{d.cardTitle}</h2></div>
            <dl className="kv">
              <dt>{d.dtCode}</dt><dd>{p.code || "—"}</dd>
              <dt>{d.dtCategory}</dt><dd>{p.category || c.other}</dd>
              <dt>{d.dtUnit}</dt><dd>{p.unit}</dd>
              <dt>{d.dtBaseUnit}</dt><dd>{p.baseUnit || p.unit}</dd>
              <dt>{d.dtConversions}</dt><dd>{p.unitConversions.length ? p.unitConversions.map((cv) => `${cv.unit}=${cv.factor}`).join(", ") : "—"}</dd>
              <dt>{d.dtStock}</dt><dd>{qty}</dd>
              <dt>{d.dtMin}</dt><dd>{p.minStock}</dd>
              <dt>{d.dtTarget}</dt><dd>{p.targetStock ?? "—"}</dd>
              <dt>{d.dtPurchase}</dt><dd>{p.purchasePrice ? fmtMoney(p.purchasePrice, locale) : "—"}</dd>
              <dt>{d.dtSale}</dt><dd>{p.salePrice ? fmtMoney(p.salePrice, locale) : "—"}</dd>
              <dt>{d.dtMargin}</dt><dd>{p.purchasePrice && p.salePrice && p.purchasePrice > 0 ? `${Math.round((p.salePrice / p.purchasePrice - 1) * 100)}%` : "—"}</dd>
              <dt>{d.dtStockValue}</dt><dd>{p.purchasePrice ? fmtMoney(qty * p.purchasePrice, locale) : "—"}</dd>
              <dt>{d.dtTotalIn}</dt><dd className="qty-in">{income?._sum.quantity ?? 0} ({income?._count ?? 0})</dd>
              <dt>{d.dtTotalOut}</dt><dd className="qty-out">{outcome?._sum.quantity ?? 0} ({outcome?._count ?? 0})</dd>
            </dl>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.warehouseTitle}</h2></div>
            <p className="small muted">{d.warehouseText}</p>
            <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link href="/new" className="btn btn-soft"><Icon name="plus" size={15} /> {c.newOperation}</Link>
              {canEdit ? <a href="#edit" className="btn btn-sm">{d.edit}</a> : null}
            </div>
            {income || outcome ? <div className="small muted" style={{ marginTop: 12 }}>{d.accounted.replace("{count}", pluralWord((income?._count ?? 0) + (outcome?._count ?? 0), c.words.moves, locale))}</div> : null}
          </section>

          {canEdit ? (
            <section className="card card-pad">
              <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.workTitle}</h2></div>
              <p className="small muted">{p.isArchived ? d.workRestoreText : d.workArchiveText}</p>
              <form action={archiveProductAction} style={{ marginTop: 12 }}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="archive" value={p.isArchived ? "0" : "1"} />
                <button className={`btn btn-sm${p.isArchived ? " btn-primary" : ""}`}>
                  <Icon name={p.isArchived ? "check" : "archive"} size={15} />
                  {p.isArchived ? d.restoreBtn : d.archiveBtn}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>

      {canEdit ? (
        <details className="panel" id="edit" style={{ marginTop: 16 }}>
          <summary><Icon name="settings" size={16} /> <span className="chev">▶</span> {d.editTitle}</summary>
          <div className="panel-body">
            <form action={updateProductAction} className="form">
              <input type="hidden" name="id" value={p.id} />
              <div className="form-row three">
                <div className="field">
                  <label>{d.nameLabel}</label>
                  <input className="input" name="name" defaultValue={p.name} required />
                </div>
                <div className="field">
                  <label>{d.codeLabel}</label>
                  <input className="input" name="code" defaultValue={p.code ?? ""} placeholder="PR-060" />
                </div>
                <div className="field">
                  <label>{d.barcodeLabel}</label>
                  <input className="input" name="barcode" defaultValue={p.barcode ?? ""} placeholder="4601234567890" maxLength={64} />
                </div>
              </div>
              <div className="form-row three">
                <div className="field">
                  <label>{d.categoryLabel}</label>
                  <input className="input" name="category" defaultValue={p.category ?? ""} placeholder={locale === "uz" ? "Profil" : "Профиль"} />
                </div>
                <div className="field">
                  <label>{d.unitLabel}</label>
                  <input className="input" name="unit" defaultValue={p.unit} placeholder={locale === "uz" ? "dona, m, kg, to'plam" : "шт., м, кг, компл."} />
                </div>
                <div className="field">
                  <label>{d.minLabel}</label>
                  <input className="input" name="minStock" type="number" min="0" step="1" defaultValue={p.minStock} />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>{d.baseUnitLabel}</label>
                  <input className="input" name="baseUnit" defaultValue={p.baseUnit || p.unit} placeholder={locale === "uz" ? "dona, m, kg" : "шт., м, кг"} />
                </div>
                <div className="field">
                  <label>{d.conversionsLabel}</label>
                  <input
                    className="input"
                    name="unitConversions"
                    defaultValue={p.unitConversions.map((cv) => `${cv.unit}=${cv.factor}`).join(", ")}
                    placeholder={locale === "uz" ? "qadoq=10, metr=2, yog'och=6" : "упаковка=10, метр=2, хлыст=6"}
                  />
                  <div className="small muted">{d.conversionsHint}</div>
                </div>
              </div>
              <div className="form-row three">
                <div className="field">
                  <label>{d.targetLabel}</label>
                  <input className="input" name="targetStock" type="number" min="0" step="1" defaultValue={p.targetStock ?? ""} placeholder={d.targetPlaceholder} />
                </div>
                <div className="field">
                  <label>{d.purchaseLabel}</label>
                  <input className="input" name="purchasePrice" inputMode="numeric" defaultValue={p.purchasePrice ?? ""} placeholder="45000" />
                </div>
                <div className="field">
                  <label>{d.saleLabel}</label>
                  <input className="input" name="salePrice" inputMode="numeric" defaultValue={p.salePrice ?? ""} placeholder="60000" />
                </div>
              </div>
              <Notice icon="alert">{d.notice}</Notice>
              <div><button className="btn btn-soft" type="submit">{c.saveChanges}</button></div>
            </form>
          </div>
        </details>
      ) : null}
    </>
  );
}
