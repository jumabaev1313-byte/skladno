import { randomUUID } from "node:crypto";
import { unstable_noStore as noStore } from "next/cache";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { returnMovementAction } from "@/app/actions";
import { getReturnedQuantity } from "@/lib/returns";
import { Flash, type SP } from "@/components/flash";
import { Notice, PageHead } from "@/components/ui";
import { str } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  noStore();
  const u = await need();
  const sp = await searchParams;
  const movementId = str(sp.movementId);
  const back = str(sp.back) || "/movements";
  const operationId = randomUUID();

  const movement = movementId
    ? await prisma.movement.findFirst({
        where: { id: movementId, companyId: u.companyId, type: "OUT", kind: { in: ["normal", "inventory"] } },
        include: { product: { select: { name: true, unit: true, baseUnit: true } }, order: { select: { number: true } } },
      })
    : null;

  const already = movement ? await getReturnedQuantity(u.companyId, movement.id) : 0;
  const remaining = movement ? Math.max(0, movement.quantity - Math.max(0, already)) : 0;

  return (
    <>
      <PageHead title="Возврат материала / Materialni qaytarish" subtitle="Выберите расход, количество и причину. Хранение — в базовой единице." />
      <Flash sp={searchParams} />
      <section className="card" style={{ maxWidth: 760 }}>
        <div className="card-head"><div><h2>Возврат</h2><p>Ошибки не удаляются: возврат создаёт отдельную запись / Xatolar o'chirilmaydi.</p></div></div>
        <div className="card-body">
          {!movement ? (
            <Notice tone="warn">Выберите расход в журнале и нажмите «Вернуть» / Jurnalda sarfni tanlang.</Notice>
          ) : (
            <form action={returnMovementAction} className="form">
              <input type="hidden" name="operationId" value={operationId} />
              <input type="hidden" name="movementId" value={movement.id} />
              <input type="hidden" name="productId" value={movement.productId} />
              <input type="hidden" name="back" value={back} />
              <div className="field">
                <label>Расход / Sarf</label>
                <input className="input" readOnly value={`#${movement.id.slice(-6)} · ${movement.product.name} · ${movement.quantity} ${movement.product.baseUnit || movement.product.unit}${movement.order ? ` · заказ №${movement.order.number}` : ""}`} />
                <div className="small muted">Уже возвращено: {Math.max(0, already)} / Доступно к возврату: {remaining}</div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>Количество (базовая единица) *</label>
                  <input className="input" name="quantity" type="number" min="1" max={Math.max(1, remaining)} step="1" defaultValue={Math.max(1, remaining)} required />
                </div>
                <div className="field">
                  <label>Причина / Sabab *</label>
                  <select className="select" name="reason" required defaultValue="Излишек / Ortiqcha">
                    <option value="Излишек / Ortiqcha">Излишек / Ortiqcha</option>
                    <option value="Брак / Brak">Брак / Brak</option>
                    <option value="Ошибка выдачи / Berishda xato">Ошибка выдачи / Berishda xato</option>
                    <option value="Другое / Boshqa">Другое / Boshqa</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Примечание / Izoh</label>
                <input className="input" name="note" placeholder="необязательно / ixtiyoriy" />
              </div>
              <Notice icon="alert">Нельзя вернуть больше выданного. Сотрудник может вернуть только свой расход за сегодня. / Berilganidan ko'p qaytarib bo'lmaydi.</Notice>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn btn-primary btn-lg" type="submit" disabled={remaining <= 0}>Оформить возврат / Qaytarishni saqlash</button>
                <Link href={back} className="btn btn-lg">Отмена</Link>
              </div>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
