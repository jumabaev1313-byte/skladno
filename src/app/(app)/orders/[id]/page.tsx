import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { setOrderStatusAction, updateOrderAction, deleteReservationAction, upsertOrderItemWithReservationAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { STATUS_LABEL, STATUS_TONE, fmtDate, fmtDateTime, movesWord, pos, toDateInput } from "@/lib/format";
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const u = await need();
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
  const materials = [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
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
          <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} /> Заказы
        </Link>
      </div>
      <PageHead
        title={`Заказ № ${order.number}`}
        subtitle={<>{order.clientName} · принят {fmtDate(order.createdAt)}{order.dueDate ? ` · срок ${fmtDate(order.dueDate)}` : ""}</>}
      >
        <StatusBadge tone={STATUS_TONE[order.status]} label={STATUS_LABEL[order.status] ?? order.status} icon={order.status === "done" ? "check" : order.status === "canceled" ? "x" : order.status === "in_work" ? "clock" : "tag"} />
      </PageHead>

      <Flash sp={searchParams} />

      {canEdit ? (
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="small muted" style={{ marginRight: 4 }}>Действия:</span>
            {order.status === "in_work" && <StatusBtn status="ready" primary>Отметить готовым</StatusBtn>}
            {order.status === "ready" && <StatusBtn status="shipped" primary>Отгружен</StatusBtn>}
            {order.status === "ready" && <StatusBtn status="in_work">Вернуть в работу</StatusBtn>}
            {order.status === "shipped" && <StatusBtn status="in_work">Вернуть в работу</StatusBtn>}
            {order.status === "cancelled" && <StatusBtn status="in_work" primary>Открыть заново</StatusBtn>}
            {(order.status === "in_work" || order.status === "ready") && <StatusBtn status="cancelled">Отменить заказ</StatusBtn>}
            <a href="#edit-order" className="btn btn-sm btn-ghost">Редактировать</a>
          </div>
          <p className="small muted" style={{ marginTop: 10 }}>
            После отгрузки заказ исчезнет из списка списания в боте, но останется в истории и отчётах.
          </p>
        </div>
      ) : null}

      {canEdit ? (
        <details className="panel" id="edit-order" style={{ marginBottom: 16 }}>
          <summary><Icon name="settings" size={16} /> <span className="chev">▶</span> Редактировать заказ</summary>
          <div className="panel-body">
            <form action={updateOrderAction} className="form">
              <input type="hidden" name="orderId" value={order.id} />
              <div className="form-row three">
                <div className="field">
                  <label>Номер заказа *</label>
                  <input className="input" name="number" defaultValue={order.number} required />
                </div>
                <div className="field">
                  <label>Клиент *</label>
                  <input className="input" name="clientName" defaultValue={order.clientName} required />
                </div>
                <div className="field">
                  <label>Срок готовности</label>
                  <input className="input" name="dueDate" type="date" defaultValue={toDateInput(order.dueDate)} />
                </div>
              </div>
              <Notice icon="alert">Номер заказа должен быть уникальным. Изменения не влияют на уже списанные материалы.</Notice>
              <div><button className="btn btn-soft" type="submit">Сохранить заказ</button></div>
            </form>
          </div>
        </details>
      ) : null}

      <div className="two-col">
        <div className="grid">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Расход материалов</h2>
                <p>{materials.length ? `${pos(materials.length)} · ${movesWord(order.movements.length)}` : "На этот заказ ещё ничего не списывали."}</p>
              </div>
            </div>
            {materials.length === 0 ? (
              <Empty title="Материалы не списаны" text="Сотрудник может списать материалы на заказ из бота или через «Новую операцию»." icon="box" />
            ) : (
              <div className="table-wrap">
                <table className="compact">
                  <thead><tr><th>Материал</th><th>Код</th><th className="right">Количество</th><th className="right">Списаний</th></tr></thead>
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
                <h2>Позиции и резерв</h2>
                <p>Свободно = остаток минус резервы активных заказов / Bo'sh = qoldiq − rezerv.</p>
              </div>
            </div>
            {items.length === 0 ? (
              <div className="card-body"><span className="small muted">Позиций пока нет. Добавьте товар и резерв ниже.</span></div>
            ) : (
              <div className="table-wrap">
                <table className="compact">
                  <thead><tr><th>Товар</th><th className="right">План</th><th className="right">Резерв</th><th className="right">Свободно</th><th></th></tr></thead>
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
                                <button className="btn btn-sm">Снять резерв</button>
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
                      <label>Товар / Mahsulot *</label>
                      <select className="select" name="productId" required defaultValue="">
                        <option value="" disabled>Выберите товар</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — свободно {availableMap.get(p.id)?.available ?? (p.stock?.quantity ?? 0)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Количество в позиции *</label>
                      <input className="input" name="quantity" type="number" min="1" step="1" required />
                    </div>
                    <div className="field">
                      <label>Резерв / Rezerv</label>
                      <input className="input" name="reserveQuantity" type="number" min="1" step="1" placeholder="по умолчанию = количеству" />
                    </div>
                  </div>
                  <Notice icon="alert">Нельзя зарезервировать больше свободного остатка. Отмена заказа снимает резерв.</Notice>
                  <div><button className="btn btn-soft" type="submit">Сохранить позицию и резерв</button></div>
                </form>
              </div>
            ) : null}
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Последние события</h2><p>Каждое действие — с именем сотрудника и временем.</p></div></div>
            {order.movements.length === 0 ? (
              <div className="card-body"><span className="small muted">Событий пока нет.</span></div>
            ) : (
              <div className="card-body">
                <div className="timeline">
                  {order.movements.slice(0, 10).map((m) => (
                    <div key={m.id} className="timeline-row">
                      <span className={`timeline-dot${m.type === "IN" ? " gray" : ""}`} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="small">
                          <b>{m.user.name}</b> {m.type === "OUT" ? "списал" : "принял"} {m.quantity} {m.product.unit} — {m.product.name}
                        </div>
                        <div className="small muted">{fmtDateTime(m.createdAt)}{m.note ? ` · ${m.note}` : ""}</div>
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
            <div className="section-title" style={{ margin: "0 0 14px" }}><h2>Карточка заказа</h2></div>
            <dl className="kv">
              <dt>Номер</dt><dd>{order.number}</dd>
              <dt>Клиент</dt><dd>{order.clientName}</dd>
              <dt>Статус</dt><dd><StatusBadge tone={STATUS_TONE[order.status]} label={STATUS_LABEL[order.status] ?? order.status} icon={order.status === "done" ? "check" : order.status === "canceled" ? "x" : order.status === "in_work" ? "clock" : "tag"} /></dd>
              <dt>Принят</dt><dd>{fmtDate(order.createdAt)}</dd>
              <dt>Срок</dt><dd>{order.dueDate ? fmtDate(order.dueDate) : "—"}</dd>
              <dt>Позиций</dt><dd>{materials.length}</dd>
              <dt>Движений</dt><dd>{order.movements.length}</dd>
            </dl>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Материалы и заказ</h2></div>
            <p className="small muted">В карточке видно, что и сколько ушло на производство. После отгрузки заказ остаётся в истории и отчётах.</p>
            <div style={{ marginTop: 14 }}>
              <Link href={`/movements?q=${encodeURIComponent(order.number)}`} className="btn btn-soft">Движения по заказу</Link>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
