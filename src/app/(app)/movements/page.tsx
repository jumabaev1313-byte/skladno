import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { CancelMovementButton } from "@/components/cancel-movement-button";
import { Flash } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Badge, Empty, PageHead, Stat } from "@/components/ui";
import { asPeriod, fmtDate, fmtTime, PERIOD_LABEL, periodStart, movesWord, pos, str } from "@/lib/format";
import { startOfLocalDay } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: import("@/components/flash").SP }) {
  const u = await need();
  const sp = await searchParams;
  const range = asPeriod(sp.range);
  const type = str(sp.type);
  const userId = str(sp.user);
  const q = str(sp.q).trim().toLowerCase();
  const start = periodStart(range);

  const [users, all] = await Promise.all([
    prisma.user.findMany({ where: { companyId: u.companyId }, orderBy: { name: "asc" } }),
    prisma.movement.findMany({
      where: { companyId: u.companyId, ...(start ? { createdAt: { gte: start } } : {}) },
      include: {
        product: true,
        user: true,
        order: true,
        reversedBy: { select: { id: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  let list = all;
  if (type === "IN" || type === "OUT") list = list.filter((m) => m.type === type);
  if (userId) list = list.filter((m) => m.userId === userId);
  if (q) list = list.filter((m) =>
    m.product.name.toLowerCase().includes(q) ||
    (m.product.code ?? "").toLowerCase().includes(q) ||
    (m.order?.number ?? "").toLowerCase().includes(q) ||
    m.user.name.toLowerCase().includes(q)
  );

  const inCount = list.filter((m) => m.type === "IN").length;
  const outCount = list.filter((m) => m.type === "OUT").length;
  const workers = new Set(list.map((m) => m.userId)).size;
  const products = new Set(list.map((m) => m.productId)).size;
  const canCancelRole = ["owner", "warehouse", "manager", "production"].includes(u.role);
  const todayStart = startOfLocalDay(new Date());
  // Возврат после отмены сохраняет текущие фильтры журнала.
  const back = `/movements${sp ? "" : ""}${new URLSearchParams({
    ...(range !== "month" ? { range } : {}),
    ...(type ? { type } : {}),
    ...(userId ? { user: userId } : {}),
    ...(q ? { q } : {}),
  }).toString() ? `?${new URLSearchParams({
    ...(range !== "month" ? { range } : {}),
    ...(type ? { type } : {}),
    ...(userId ? { user: userId } : {}),
    ...(q ? { q } : {}),
  }).toString()}` : ""}`;

  const link = (patch: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    if (range !== "month") s.set("range", range);
    if (type) s.set("type", type);
    if (userId) s.set("user", userId);
    if (q) s.set("q", q);
    for (const [k, v] of Object.entries(patch)) {
      if (!v) s.delete(k); else s.set(k, v);
    }
    const out = s.toString();
    return out ? `/movements?${out}` : "/movements";
  };

  const exportHref = `/api/export/movements?${new URLSearchParams({
    range, ...(type ? { type } : {}), ...(userId ? { user: userId } : {}), ...(q ? { q } : {}),
  })}`;

  return (
    <>
      <PageHead title="Движения" subtitle="Приходы, расходы и исправления с именем сотрудника и временем.">
        <Link href="/new" className="btn btn-primary"><Icon name="plus" size={16} /> Новая операция</Link>
      </PageHead>

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <Stat label="Всего движений" value={list.length} hint={PERIOD_LABEL[range]} icon="swap" />
        <Stat label="Приходы" value={inCount} hint="Поступления на склад" icon="arrowDown" tone="ok" />
        <Stat label="Расходы" value={outCount} hint="Списания и выдачи" icon="arrowUp" />
        <Stat label="Сотрудников" value={workers} hint={`${pos(products)} в обороте`} icon="users" />
      </div>

      <section className="card">
        <div className="card-head" style={{ paddingBottom: 12, flexWrap: "wrap", gap: 10 }}>
          <div className="chips">
            {(Object.keys(PERIOD_LABEL) as (keyof typeof PERIOD_LABEL)[]).map((p) => (
              <Link key={p} href={link({ range: p })} className={`chip${range === p ? " active" : ""}`}>{PERIOD_LABEL[p]}</Link>
            ))}
          </div>
          <div className="right" style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <a className="btn btn-sm" href={exportHref}><Icon name="download" size={15} /> Экспорт</a>
          </div>
        </div>

        <div className="card-head" style={{ paddingTop: 0, paddingBottom: 14 }}>
          <form method="get" action="/movements" className="filters" style={{ flex: 1 }}>
            {range !== "month" && <input type="hidden" name="range" value={range} />}
            <div className="search-box grow">
              <Icon name="search" size={16} className="ico" />
              <input className="input" name="q" defaultValue={q} placeholder="Поиск по товару, коду, заказу или сотруднику" />
            </div>
            <select className="select" name="type" defaultValue={type} style={{ width: 150 }}>
              <option value="">Все типы</option>
              <option value="IN">Приход</option>
              <option value="OUT">Расход</option>
            </select>
            <select className="select" name="user" defaultValue={userId} style={{ width: 190 }}>
              <option value="">Все сотрудники</option>
              {users.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button className="btn">Применить</button>
            {(type || userId || q) && <Link href={link({ type: undefined, user: undefined, q: undefined })} className="btn btn-ghost">Сбросить</Link>}
          </form>
        </div>

        {list.length === 0 ? (
          <Empty title="Движений не найдено" text="Измените период или фильтры, либо оформите новую операцию." icon="swap" action={<Link href="/new" className="btn btn-primary">Новая операция</Link>} />
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Время</th><th>Тип</th><th>Товар</th><th className="right">Количество</th><th>Сотрудник</th><th>Источник</th><th>Заказ / основание</th><th></th></tr>
                </thead>
                <tbody>
                  {list.slice(0, 200).map((m) => (
                    <tr key={m.id}>
                      <td className="nowrap">
                        <div className="num">{fmtTime(m.createdAt)}</div>
                        <div className="small muted">{fmtDate(m.createdAt)}</div>
                      </td>
                      <td>{m.type === "IN" ? <Badge tone="success">Приход</Badge> : <Badge tone="danger">Расход</Badge>}</td>
                      <td>
                        <Link href={`/products/${m.productId}`} className="strong">{m.product.name}</Link>
                        {m.product.code ? <div className="small muted num">{m.product.code}</div> : null}
                      </td>
                      <td className={`right num strong ${m.type === "IN" ? "qty-in" : "qty-out"}`}>
                        {m.type === "IN" ? "+" : "−"}{m.quantity} {m.product.unit}
                      </td>
                      <td>{m.user.name}</td>
                      <td>
                        {m.source === "bot" ? (
                          <Badge tone="info">бот</Badge>
                        ) : (
                          <span className="small muted">веб</span>
                        )}
                      </td>
                      <td className="muted">
                        {m.order ? <Link href={`/orders/${m.orderId}`} className="strong" style={{ color: "var(--green)" }}>№ {m.order.number}</Link> : (m.note || "Без заказа / Buyurtmasiz")}
                        {m.reversedBy ? <div className="small muted">Отменено / Bekor qilingan</div> : null}
                        {m.kind === "reversal" ? <div className="small muted">Отмена / Bekor qilish</div> : null}
                        {m.kind === "return" ? <div className="small muted">Возврат / Qaytarish{m.reason ? `: ${m.reason}` : ""}</div> : null}
                      </td>
                      <td className="right" style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        {m.type === "OUT" && !m.reversedBy && (m.kind === "normal" || m.kind === "inventory") && canCancelRole ? (
                          <Link href={`/returns/new?movementId=${m.id}&back=${encodeURIComponent(back)}`} className="btn btn-sm">Вернуть</Link>
                        ) : null}
                        {canCancelRole && !m.reversedBy && m.kind !== "reversal" && (u.role === "owner" || (m.userId === u.id && new Date(m.createdAt) >= todayStart)) ? (
                          <CancelMovementButton movementId={m.id} back={back} />
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card-body" style={{ paddingTop: 12, paddingBottom: 14 }}>
              <span className="small muted">Показано {Math.min(list.length, 200)} из {movesWord(list.length)}</span>
            </div>
          </>
        )}
      </section>
    </>
  );
}
