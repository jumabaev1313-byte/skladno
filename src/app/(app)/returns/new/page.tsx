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
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";

// Канонические значения причин (как в messages.ts); подписи берутся из словаря.
const RETURN_REASON_VALUES = ["Излишек", "Брак", "Ошибка выдачи", "Другое"];

export default async function Page({ searchParams }: { searchParams: SP }) {
  noStore();
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].returns;
  const c = dict[locale].common;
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
      <PageHead title={d.title} subtitle={d.subtitle} />
      <Flash sp={searchParams} locale={locale} />
      <section className="card" style={{ maxWidth: 760 }}>
        <div className="card-head"><div><h2>{d.headTitle}</h2><p>{d.headText}</p></div></div>
        <div className="card-body">
          {!movement ? (
            <Notice tone="warn">{d.noMovement}</Notice>
          ) : (
            <form action={returnMovementAction} className="form">
              <input type="hidden" name="operationId" value={operationId} />
              <input type="hidden" name="movementId" value={movement.id} />
              <input type="hidden" name="productId" value={movement.productId} />
              <input type="hidden" name="back" value={back} />
              <div className="field">
                <label>{d.movementLabel}</label>
                <input className="input" readOnly value={`#${movement.id.slice(-6)} · ${movement.product.name} · ${movement.quantity} ${movement.product.baseUnit || movement.product.unit}${movement.order ? ` · ${d.orderNo}${movement.order.number}` : ""}`} />
                <div className="small muted">{d.alreadyReturned} {Math.max(0, already)} / {d.availableToReturn} {remaining}</div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label>{d.qtyLabel}</label>
                  <input className="input" name="quantity" type="number" min="1" max={Math.max(1, remaining)} step="1" defaultValue={Math.max(1, remaining)} required />
                </div>
                <div className="field">
                  <label>{d.reasonLabel}</label>
                  <select className="select" name="reason" required defaultValue={RETURN_REASON_VALUES[0]}>
                    {RETURN_REASON_VALUES.map((value, i) => <option key={value} value={value}>{d.reasons[i]}</option>)}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>{d.noteLabel}</label>
                <input className="input" name="note" placeholder={d.notePlaceholder} />
              </div>
              <Notice icon="alert">{d.notice}</Notice>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn btn-primary btn-lg" type="submit" disabled={remaining <= 0}>{d.submit}</button>
                <Link href={back} className="btn btn-lg">{c.cancel}</Link>
              </div>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
