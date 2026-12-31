import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { setOrderStatusAction, updateOrderAction, deleteReservationAction, upsertOrderItemWithReservationAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { STATUS_TONE, fmtDate, fmtDateTime, pluralWord, toDateInput } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { localizeNote } from "@/lib/messages";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].order;
  const c = dict[locale].common;
  const statusLabel = (s: string) => c.statusLabel[s as keyof typeof c.statusLabel] ?? s;
  const statusIcon = (s: string) => s === "done" ? "check" : s === "canceled" ? "x" : s === "in_work" ? "clock" : "tag";
  const order = await prisma.order.findFirst({
    where: { id, companyId: u.companyId },
    include: {
      movements: { include: { product: true, user: true }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!order) notFound();

  const [items, reservations, products] = await Promise.all([
    prisma.orderItem.findMany({
      where: { orderId: id, companyId: u.companyId },
      include: { product: { select: { name: true, unit: true, baseUnit: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.reservation.findMany({ where: { orderId: id, companyId: u.companyId }, orderBy: { createdAt: "asc" } }),
    prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      include: { stock: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const availableMap = await getAvailableStockMap(u.companyId, products.map((p) => p.id));
  const reservedByProduct = new Map(reservations.map((r) => [r.productId, r]));

  const byProduct = new Map<string, { id: string; name: string; code: string | null; unit: string; qty: number; count: number }>();
  for (const m of order.movements) {
    if (m.type !== "OUT") continue;
    const key = m.productId;
    const cur = byProduct.get(key) ?? { id: m.productId, name: m.product.name, code: m.product.code, unit: m.product.unit, qty: 0, count: 0 };
    cur.qty += m.quantity;
    cur.count += 1;
    byProduct.set(key, cur);
  }
  const materials = [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name, locale));
  const canEdit = u.role === "owner" || u.role === "manager";

  const StatusBtn = ({ status, children, primary }: { status: string; children: React.ReactNode; primary?: boolean }) => (
    <form action={setOrderStatusAction}>
      <input type="hidden" name="orderId" value={order.id} />
      <input type="hidden" name="status" value={status} />
      <button className={`btn btn-sm${primary ? " btn-primary" : ""}`}>{children}</button>
    </form>
  );

  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <Link href="/orders" className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} /> {d.back}
        </Link>
      </div>
      <PageHead
        title={`${d.titlePrefix} ${order.number}`}
        subtitle={<>{order.clientName} · {d.accepted} {fmtDate(order.createdAt, locale)}{order.dueDate ? ` · ${d.due} ${fmtDate(order.dueDate, locale)}` : ""}</>}
      >
        <StatusBadge tone={STATUS_TONE[order.status]} label={statusLabel(order.status)} icon={statusIcon(order.status)} />
      </PageHead>

      <Flash sp={searchParams} locale={locale} />

      {canEdit ? (
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="small muted" style={{ marginRight: 4 }}>{d.actionsLabel}</span>
            {order.status === "in_work" && <StatusBtn status="ready" primary>{d.markReady}</StatusBtn>}
            {order.status === "ready" && <StatusBtn status="shipped" primary>{d.shipped}</StatusBtn>}
            {order.status === "ready" && <StatusBtn status="in_work">{d.returnToWork}</StatusBtn>}
            {order.status === "shipped" && <StatusBtn status="in_work">{d.returnToWork}</StatusBtn>}
            {order.status === "cancelled" && <StatusBtn status="in_work" primary>{d.reopen}</StatusBtn>}
            {(order.status === "in_work" || order.status === "ready") && <StatusBtn status="cancelled">{d.cancelOrder}</StatusBtn>}
            <a href="#edit-order" className="btn btn-sm btn-ghost">{d.edit}</a>
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>{d.afterShipNotice}</p>
        </div>
      ) : null}

      {canEdit ? (
        <details className="panel" id="edit-order" style={{ marginBottom: 16 }}>
          <summary><Icon name="settings" size={16} /> <span className="chev">▶</span> {d.editTitle}</summary>
          <div className="panel-body">
            <form action={updateOrderAction} className="form">
              <input type="hidden" name="orderId" value={order.id} />
              <div className="form-row three">
                <div className="field">
                  <label>{d.numberLabel}</label>
                  <input className="input" name="number" defaultValue={order.number} required />
                </div>
                <div className="field">
                  <label>{d.clientLabel}</label>
                  <input className="input" name="clientName" defaultValue={order.clientName} required />
                </div>
                <div className="field">
                  <label>{d.dueLabel}</label>
                  <input className="input" name="dueDate" type="date" defaultValue={toDateInput(order.dueDate)} />
                </div>
              </div>
              <Notice icon="alert">{d.notice}</Notice>
              <div><button className="btn btn-soft" type="submit">{d.save}</button></div>
            </form>
          </div>
        </details>
      ) : null}

      <div className="two-col">
        <div className="grid">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.materialsTitle}</h2>
                <p>{materials.length ? `${pluralWord(materials.length, c.words.positions, locale)} · ${pluralWord(order.movements.length, c.words.moves, locale)}` : d.materialsLead}</p>
              </div>
            </div>
            {materials.length === 0 ? (
              <Empty title={d.emptyMaterialsTitle} text={d.emptyMaterialsText} icon="box" />
            ) : (
              <div className="table-wrap">
                <table className="compact">
                  <thead><tr><th>{d.thMaterial}</th><th>{d.thCode}</th><th className="right">{d.thQty}</th><th className="right">{d.thIssues}</th></tr></thead>
                  <tbody>
                    {materials.map((m) => (
                      <tr key={m.id}>
                        <td className="strong">{m.name}</td>
                        <td className="muted num">{m.code || "—"}</td>
                        <td className="right num strong">{m.qty} {m.unit}</td>
                        <td className="right num muted">{m.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.positionsTitle}</h2>
                <p>{d.positionsLead}</p>
              </div>
            </div>
            {items.length === 0 ? (
              <div className="card-body"><span className="small muted">{d.noItems}</span></div>
            ) : (
              <div className="table-wrap">
                <table className="compact">
                  <thead><tr><th>{d.thProduct}</th><th className="right">{d.thPlan}</th><th className="right">{d.thReserve}</th><th className="right">{d.thFree}</th><th></th></tr></thead>
                  <tbody>
                    {items.map((item) => {
                      const reserved = reservedByProduct.get(item.productId)?.quantity ?? 0;
                      const free = availableMap.get(item.productId)?.available ?? 0;
                      const unit = item.product.baseUnit || item.product.unit;
                      return (
                        <tr key={item.id}>
                          <td className="strong">{item.product.name}</td>
                          <td className="right num">{item.quantity} {unit}</td>
                          <td className="right num">{reserved} {unit}</td>
                          <td className="right num">{free} {unit}</td>
                          <td className="right">
                            {canEdit && reserved > 0 ? (
                              <form action={deleteReservationAction}>
                                <input type="hidden" name="id" value={reservedByProduct.get(item.productId)!.id} />
                                <input type="hidden" name="back" value={`/orders/${order.id}`} />
                                <button className="btn btn-sm">{d.releaseReserve}</button>
                              </form>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {canEdit ? (
              <div className="card-body">
                <form action={upsertOrderItemWithReservationAction} className="form">
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="back" value={`/orders/${order.id}`} />
                  <div className="form-row three">
                    <div className="field">
                      <label>{d.productLabel}</label>
                      <select className="select" name="productId" required defaultValue="">
                        <option value="" disabled>{d.selectProduct}</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {d.freeLabel} {availableMap.get(p.id)?.available ?? (p.stock?.quantity ?? 0)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>{d.qtyLabel}</label>
                      <input className="input" name="quantity" type="number" min="1" step="1" required />
                    </div>
                    <div className="field">
                      <label>{d.reserveLabel}</label>
                      <input className="input" name="reserveQuantity" type="number" min="1" step="1" placeholder={d.reservePlaceholder} />
                    </div>
                  </div>
                  <Notice icon="alert">{d.noticeReserve}</Notice>
                  <div><button className="btn btn-soft" type="submit">{d.savePosition}</button></div>
                </form>
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="card-head"><div><h2>{d.recentTitle}</h2><p>{d.recentLead}</p></div></div>
            {order.movements.length === 0 ? (
              <div className="card-body"><span className="small muted">{d.noEvents}</span></div>
            ) : (
              <div className="card-body">
                <div className="timeline">
                  {order.movements.slice(0, 10).map((m) => (
                    <div key={m.id} className="timeline-row">
                      <span className={`timeline-dot${m.type === "IN" ? " gray" : ""}`} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="small">
                          <b>{m.user.name}</b> {m.type === "OUT" ? d.issuedVerb : d.receivedVerb} {m.quantity} {m.product.unit} — {m.product.name}
                        </div>
                        <div className="small muted">{fmtDateTime(m.createdAt, locale)}{m.note ? ` · ${localizeNote(m.note, locale)}` : ""}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 14px" }}><h2>{d.cardTitle}</h2></div>
            <dl className="kv">
              <dt>{d.dtNumber}</dt><dd>{order.number}</dd>
              <dt>{d.dtClient}</dt><dd>{order.clientName}</dd>
              <dt>{d.dtStatus}</dt><dd><StatusBadge tone={STATUS_TONE[order.status]} label={statusLabel(order.status)} icon={statusIcon(order.status)} /></dd>
              <dt>{d.dtAccepted}</dt><dd>{fmtDate(order.createdAt, locale)}</dd>
              <dt>{d.dtDue}</dt><dd>{order.dueDate ? fmtDate(order.dueDate, locale) : "—"}</dd>
              <dt>{d.dtPositions}</dt><dd>{materials.length}</dd>
              <dt>{d.dtMoves}</dt><dd>{order.movements.length}</dd>
            </dl>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.aboutTitle}</h2></div>
            <p className="small muted">{d.aboutText}</p>
            <div style={{ marginTop: 14 }}>
              <Link href={`/movements?q=${encodeURIComponent(order.number)}`} className="btn btn-soft">{d.movementsLink}</Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
