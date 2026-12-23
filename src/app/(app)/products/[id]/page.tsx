import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { archiveProductAction, updateProductAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { fmtDateTime, fmtMoney, isLow, pos } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params;
  const u = await need();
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
          <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} /> Товары и остатки
        </Link>
      </div>
      <PageHead title={p.name} subtitle={p.category ? `Категория: ${p.category}` : "Без категории"}>
        <Link href={`/movements?q=${encodeURIComponent(p.name)}`} className="btn">Движения по товару</Link>
      </PageHead>

      <Flash sp={searchParams} />

      <div className="two-col">
        <div className="grid">
          <section className="card card-pad">
            <div className="product-card-top">
              <span className="product-emoji"><Icon name={p.isArchived ? "archive" : "box"} size={26} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {p.isArchived ? (
                    <StatusBadge tone="neutral" label="В архиве" icon="archive" />
                  ) : low ? (
                    <StatusBadge tone="warn" label="Ниже минимума" />
                  ) : (
                    <StatusBadge tone="success" label="В наличии" />
                  )}
                  {p.code ? <StatusBadge tone="info" label={`Код: ${p.code}`} icon="tag" /> : null}
                </div>
                <div style={{ display: "flex", alignItems: "flex-end", gap: 12, marginTop: 14 }}>
                  <div className="big-number" style={low ? { color: "var(--amber)" } : p.isArchived ? { color: "var(--muted)" } : undefined}>{qty}</div>
                  <div className="muted" style={{ paddingBottom: 4 }}>{p.unit} на складе</div>
                </div>
                {p.isArchived ? (
                  <Notice icon="archive">Товар в архиве: он скрыт из списков и бота, но история и остаток сохранены.</Notice>
                ) : low ? (
                  <div className="notice warn" style={{ marginTop: 14 }}>
                    <Icon name="alert" size={16} className="ico" />
                    <div>Остаток ниже минимума ({p.minStock} {p.unit}). Пора докупить.</div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Последние движения</h2><p>Кто и когда брал или принимал товар.</p></div></div>
            {p.movements.length === 0 ? (
              <Empty title="Движений пока нет" text="Товар ещё не принимали и не списывали." icon="swap" />
            ) : (
              <div className="table-wrap cards-mobile">
                <table className="compact table-cards">
                  <thead><tr><th>Когда</th><th>Тип</th><th>Кол-во</th><th>Сотрудник</th><th>Заказ</th></tr></thead>
                  <tbody>
                    {p.movements.map((m) => (
                      <tr key={m.id}>
                        <td data-label="Когда" className="muted num nowrap">{fmtDateTime(m.createdAt)}</td>
                        <td data-label="Тип">{m.type === "IN" ? <StatusBadge tone="success" label="Приход" icon="arrowDown" /> : <StatusBadge tone="danger" label="Расход" icon="arrowUp" />}</td>
                        <td data-label="Кол-во" className={`num strong ${m.type === "IN" ? "qty-in" : "qty-out"}`}>{m.type === "IN" ? "+" : "−"}{m.quantity} {p.unit}</td>
                        <td data-label="Сотрудник">{m.user.name}</td>
                        <td data-label="Заказ" className="muted">{m.order ? `№ ${m.order.number}` : m.note || "—"}</td>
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
            <div className="section-title" style={{ margin: "0 0 14px" }}><h2>Карточка товара</h2></div>
            <dl className="kv">
              <dt>Код</dt><dd>{p.code || "—"}</dd>
              <dt>Категория</dt><dd>{p.category || "Другое"}</dd>
              <dt>Единица</dt><dd>{p.unit}</dd>
              <dt>Базовая единица</dt><dd>{p.baseUnit || p.unit}</dd>
              <dt>Коэффициенты</dt><dd>{p.unitConversions.length ? p.unitConversions.map((c) => `${c.unit}=${c.factor}`).join(", ") : "—"}</dd>
              <dt>Остаток</dt><dd>{qty}</dd>
              <dt>Минимум</dt><dd>{p.minStock}</dd>
              <dt>Целевой запас</dt><dd>{p.targetStock ?? "—"}</dd>
              <dt>Цена закупки</dt><dd>{p.purchasePrice ? fmtMoney(p.purchasePrice) : "—"}</dd>
              <dt>Цена продажи</dt><dd>{p.salePrice ? fmtMoney(p.salePrice) : "—"}</dd>
              <dt>Наценка</dt><dd>{p.purchasePrice && p.salePrice && p.purchasePrice > 0 ? `${Math.round((p.salePrice / p.purchasePrice - 1) * 100)}%` : "—"}</dd>
              <dt>Стоимость остатка</dt><dd>{p.purchasePrice ? fmtMoney(qty * p.purchasePrice) : "—"}</dd>
              <dt>Всего приходов</dt><dd className="qty-in">{income?._sum.quantity ?? 0} ({income?._count ?? 0})</dd>
              <dt>Всего расходов</dt><dd className="qty-out">{outcome?._sum.quantity ?? 0} ({outcome?._count ?? 0})</dd>
            </dl>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Склад</h2></div>
            <p className="small muted">
              Остаток рассчитывается из истории движений: приходы минус расходы. Ошибочные записи не удаляются,
              а исправляются встречной записью.
            </p>
            <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link href="/new" className="btn btn-soft"><Icon name="plus" size={15} /> Новая операция</Link>
              {canEdit ? <a href="#edit" className="btn btn-sm">Редактировать</a> : null}
            </div>
            {income || outcome ? <div className="small muted" style={{ marginTop: 12 }}>Учтено {pos((income?._count ?? 0) + (outcome?._count ?? 0))} движений.</div> : null}
          </section>

          {canEdit ? (
            <section className="card card-pad">
              <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Работа с товаром</h2></div>
              <p className="small muted">
                {p.isArchived
                  ? "Верните товар в работу, чтобы он снова появился в остатках, боте и выборе операций."
                  : "Архив скрывает товар из остатков и бота. История движений и отчёты сохраняются."}
              </p>
              <form action={archiveProductAction} style={{ marginTop: 12 }}>
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="archive" value={p.isArchived ? "0" : "1"} />
                <button className={`btn btn-sm${p.isArchived ? " btn-primary" : ""}`}>
                  <Icon name={p.isArchived ? "check" : "archive"} size={15} />
                  {p.isArchived ? "Вернуть в работу" : "Перенести в архив"}
                </button>
              </form>
            </section>
          ) : null}
        </div>
      </div>

      {canEdit ? (
        <details className="panel" id="edit" style={{ marginTop: 16 }}>
          <summary><Icon name="settings" size={16} /> <span className="chev">▶</span> Редактировать товар</summary>
          <div className="panel-body">
            <form action={updateProductAction} className="form">
              <input type="hidden" name="id" value={p.id} />
              <div className="form-row three">
                <div className="field">
                  <label>Название *</label>
                  <input className="input" name="name" defaultValue={p.name} required />
                </div>
                <div className="field">
                  <label>Код</label>
                  <input className="input" name="code" defaultValue={p.code ?? ""} placeholder="PR-060" />
                </div>
                <div className="field">
                  <label>Штрихкод</label>
                  <input className="input" name="barcode" defaultValue={p.barcode ?? ""} placeholder="4601234567890" maxLength={64} />
                </div>
              </div>
              <div className="form-row three">
                <div className="field">
                  <label>Категория</label>
                  <input className="input" name="category" defaultValue={p.category ?? ""} placeholder="Профиль" />
                </div>
                <div className="field">
                  <label>Единица измерения</label>
                  <input className="input" name="unit" defaultValue={p.unit} placeholder="шт., м, кг, компл." />
                </div>
                <div className="field">
                  <label>Минимальный остаток</label>
                  <input className="input" name="minStock" type="number" min="0" step="1" defaultValue={p.minStock} />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>Базовая единица / Asosiy birlik</label>
                  <input className="input" name="baseUnit" defaultValue={p.baseUnit || p.unit} placeholder="шт., м, кг" />
                </div>
                <div className="field">
                  <label>Коэффициенты / Koeffitsiyentlar</label>
                  <input
                    className="input"
                    name="unitConversions"
                    defaultValue={p.unitConversions.map((c) => `${c.unit}=${c.factor}`).join(", ")}
                    placeholder="упаковка=10, метр=2, хлыст=6"
                  />
                  <div className="small muted">Строка на единицу: сколько базовых единиц в одной. Изменения не пересчитывают прошлое.</div>
                </div>
              </div>
              <div className="form-row three">
                <div className="field">
                  <label>Целевой запас</label>
                  <input className="input" name="targetStock" type="number" min="0" step="1" defaultValue={p.targetStock ?? ""} placeholder="Минимум × 2" />
                </div>
                <div className="field">
                  <label>Цена закупки, сум</label>
                  <input className="input" name="purchasePrice" inputMode="numeric" defaultValue={p.purchasePrice ?? ""} placeholder="45000" />
                </div>
                <div className="field">
                  <label>Цена продажи, сум</label>
                  <input className="input" name="salePrice" inputMode="numeric" defaultValue={p.salePrice ?? ""} placeholder="60000" />
                </div>
              </div>
              <Notice icon="alert">Остаток меняется только через приход и расход — здесь редактируются карточка, цены и порог закупки.</Notice>
              <div><button className="btn btn-soft" type="submit">Сохранить изменения</button></div>
            </form>
          </div>
        </details>
      ) : null}
    </>
  );
}
