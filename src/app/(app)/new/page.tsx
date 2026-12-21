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
import { getAvailableStockMap } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  // Форма не должна попадать в кэш: иначе повтор открытой страницы прислал бы
  // уже использованный ключ и операция выглядела бы как дубль.
  noStore();
  const u = await need();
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
      <PageHead title="Новая операция" subtitle="Зафиксируйте движение материалов — запись сразу появится в журнале." />

      <div className="tabs" style={{ marginBottom: 18 }}>
        <Link href="/new?type=in" className={`tab${type === "in" ? " active" : ""}`}><Icon name="arrowDown" size={15} /> Приход</Link>
        <Link href="/new?type=out" className={`tab${type === "out" ? " active" : ""}`}><Icon name="arrowUp" size={15} /> Расход</Link>
      </div>

      <Flash sp={searchParams} />

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{type === "in" ? "Приход материалов" : "Расход материалов"}</h2>
              <p>{type === "in" ? "Что пришло на склад: количество и поставщик." : "Что и на какой заказ списываем."}</p>
            </div>
          </div>
          <div className="card-body">
            {blocked ? (
              <Notice tone="warn">Оформлять приход может владелец или кладовщик.</Notice>
            ) : products.length === 0 ? (
              <Notice tone="warn">Сначала добавьте товары в разделе <Link href="/products" style={{ textDecoration: "underline" }}>«Товары и остатки»</Link>.</Notice>
            ) : (
              <form action={type === "in" ? receiptAction : issueAction} className="form">
                <input type="hidden" name="operationId" value={operationId} />
                <div className="field">
                  <label>Товар *</label>
                  <select className="select" name="productId" required defaultValue="">
                    <option value="" disabled>Выберите товар</option>
                    {products.map((p) => {
                      const base = p.baseUnit || p.unit || "шт.";
                      const free = availableMap.get(p.id)?.available ?? (p.stock?.quantity ?? 0);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name} — свободно {free} {base}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {type === "out" && (
                  <div className="form-row">
                    <div className="field">
                      <label>Заказ</label>
                      <select className="select" name="orderId" defaultValue="">
                        <option value="">Без заказа</option>
                        {orders.map((o) => <option key={o.id} value={o.id}>№ {o.number} — {o.clientName}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label>Основание (если без заказа)</label>
                      <select className="select" name="reason" defaultValue={REASONS[0]}>
                        {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                  </div>
                )}

                <div className="form-row">
                  <div className="field">
                    <label>Количество *</label>
                    <input className="input" name="quantity" type="number" min="1" step="1" placeholder="Например, 40" required />
                  </div>
                  <div className="field">
                    <label>Единица / Birlik</label>
                    <select className="select" name="unit" defaultValue={products[0]?.baseUnit || products[0]?.unit || "шт."}>
                      {Array.from(new Set(products.flatMap((p) => [p.baseUnit || p.unit || "шт.", ...p.unitConversions.map((c) => c.unit)]))).map((unit) => (
                        <option key={unit} value={unit}>{unit}</option>
                      ))}
                    </select>
                    <div className="small muted">Хранится в базовой единице товара / Tovarning asosiy birligida saqlanadi. Неизвестная единица или дробь будет отклонена.</div>
                  </div>
                </div>
                <div className="field">
                  <label>{type === "in" ? "Поставщик / Yetkazuvchi" : "Примечание / Izoh"}</label>
                  <input className="input" name="note" placeholder={type === "in" ? "профиль-плюс" : "необязательно / ixtiyoriy"} />
                </div>

                <Notice icon="alert">
                  {type === "in"
                    ? "Остаток увеличится сразу после подтверждения."
                    : "Остаток уменьшится. Если остатка не хватит, запись будет отклонена — минус невозможен."}
                </Notice>

                <div style={{ display: "flex", gap: 10 }}>
                  <button className="btn btn-primary btn-lg">
                    <Icon name={type === "in" ? "arrowDown" : "arrowUp"} size={17} />
                    Записать {type === "in" ? "приход" : "расход"}
                  </button>
                  <Link href="/dashboard" className="btn btn-lg">Отмена</Link>
                </div>
              </form>
            )}
          </div>
        </section>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 12px" }}><h2>Что произойдёт</h2></div>
            <div className="timeline">
              <div className="timeline-row"><span className="timeline-dot" /><div className="small">Выбираете товар и количество — остаток проверяется автоматически.</div></div>
              <div className="timeline-row"><span className="timeline-dot" /><div className="small">Запись сохраняется с вашим именем, временем и заказом.</div></div>
              <div className="timeline-row"><span className="timeline-dot" /><div className="small">Если остаток впервые опустился до минимума, владелец получит уведомление в Telegram.</div></div>
            </div>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 8px" }}><h2>В Telegram быстрее</h2></div>
            <p className="small muted">В боте те же действия занимают несколько нажатий: выберите товар, заказ и отправьте количество сообщением.</p>
            <div style={{ marginTop: 12 }}>
              <a className="btn btn-soft" href={process.env.NEXT_PUBLIC_BOT_URL || "/help"}><Icon name="send" size={15} /> Открыть бота</a>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
