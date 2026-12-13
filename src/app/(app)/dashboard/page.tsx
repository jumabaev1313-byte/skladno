import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Badge, Empty, PageHead, Stat } from "@/components/ui";
import {
  STATUS_LABEL, STATUS_TONE, fmtDate, fmtMoneyShort, fmtTime, isLow, movesWord,
  ordersWord, plural, productsWord, todayTitle,
} from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Home() {
  const u = await need();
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

  const categories = new Set(products.map((p) => p.category || "Другое")).size;
  const low = lowAll.filter((p) => isLow(p.stock?.quantity ?? 0, p.minStock));
  const activeCount = await prisma.order.count({ where: { companyId: u.companyId, status: { in: ["in_work", "ready"] } } });
  const readyCount = await prisma.order.count({ where: { companyId: u.companyId, status: "ready" } });
  const inToday = today.filter((m) => m.type === "IN").length;
  const outToday = today.filter((m) => m.type === "OUT").length;
  const botUrl = process.env.NEXT_PUBLIC_BOT_URL || "/help";
  const external = botUrl.startsWith("http");
  const stockValue = products.reduce((sum, p) => sum + (p.stock?.quantity ?? 0) * (p.purchasePrice ?? 0), 0);
  const priced = products.filter((p) => (p.stock?.quantity ?? 0) > 0 && p.purchasePrice).length;

  const onboarding = [
    { done: products.length > 0, title: "Добавьте товар", text: "Вручную или импортом из Excel.", href: "/products#add" },
    { done: telegramUsers > 0, title: "Подключите бота", text: "Приход и расход прямо в Telegram.", href: "/settings#telegram" },
    { done: receipts > 0, title: "Запишите первый приход", text: "Остатки появятся сразу.", href: "/new?type=in" },
  ];
  const doneSteps = onboarding.filter((s) => s.done).length;
  const showOnboarding = u.role !== "viewer" && doneSteps < onboarding.length;

  return (
    <>
      <PageHead
        title="Склад под контролем"
        subtitle={<>{todayTitle()} · сводка за сегодня</>}
      >
        <Link href="/movements" className="btn">Все движения <Icon name="chevronRight" size={15} /></Link>
      </PageHead>

      {showOnboarding ? (
        <section className="card card-pad onboard" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
            <span className="list-ico in"><Icon name="sparkles" size={17} /></span>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h2 style={{ fontSize: 16 }}>Настройте склад за 3 шага</h2>
              <p className="small muted" style={{ marginTop: 4 }}>
                Блок останется на главной, пока все шаги не будут выполнены.
              </p>
            </div>
            <Badge tone="info">{doneSteps} из {onboarding.length}</Badge>
          </div>
          <div className="onboard-steps">
            {onboarding.map((s, i) => (
              <Link key={s.title} href={s.href} className={`onboard-step${s.done ? " done" : ""}`}>
                <span className="mark">{s.done ? <Icon name="check" size={14} /> : i + 1}</span>
                <span style={{ flex: 1 }}>
                  <b>{s.title}</b>
                  <small>{s.done ? "Готово" : s.text}</small>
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
          label="Товаров на складе"
          value={products.length}
          hint={`В ${categories} ${plural(categories, ["категории", "категориях", "категориях"])}`}
          icon="box"
        />
        <Stat
          label="Ниже минимума"
          value={low.length}
          hint={low.length ? "Требуют закупки" : "Все запасы в норме"}
          tone="warn"
          icon="alert"
        />
        <Stat
          label="Движений за сегодня"
          value={today.length}
          hint={`${inToday} ${plural(inToday, ["приход", "прихода", "приходов"])} · ${outToday} ${plural(outToday, ["расход", "расхода", "расходов"])}`}
          icon="swap"
        />
        <Stat
          label="Стоимость остатка"
          value={fmtMoneyShort(stockValue)}
          hint={stockValue > 0 ? `${priced} ${plural(priced, ["позиция", "позиции", "позиций"])} с ценой` : "Укажите закупочные цены"}
          icon="tag"
        />
      </div>

      <div className="two-col" style={{ marginTop: 16 }}>
        <div className="grid">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Пора пополнить запасы</h2>
                <p>
                  {low.length
                    ? `${productsWord(low.length)} ниже минимального остатка. Проверьте список перед закупкой.`
                    : "Все позиции выше минимального остатка."}
                </p>
              </div>
              <div className="right"><Link href="/products?filter=low" className="btn btn-sm">Все остатки</Link></div>
            </div>
            <div className="card-body" style={{ paddingTop: 14 }}>
              {low.length === 0 ? (
                <Empty title="Заканчивающихся товаров нет" text="Когда остаток опустится ниже порога, позиция появится здесь." icon="check" />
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
                          <small>Минимум: {p.minStock} {p.unit}</small>
                          <span className="progress warn" style={{ marginTop: 7 }}><span style={{ width: `${ratio}%` }} /></span>
                        </span>
                        <span className="list-side">
                          <b style={{ color: "var(--amber)" }}>{q} {p.unit}</b>
                          <small>{q === 0 ? "закончился" : "осталось"}</small>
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
                <h2>Последние движения</h2>
                <p>Кто, что и на какой заказ — в реальном времени.</p>
              </div>
              <div className="right"><Link href="/movements" className="btn btn-sm">Журнал</Link></div>
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {recent.length === 0 ? (
                <Empty title="Движений пока нет" text="Оформите приход или расход в боте либо через «Новую операцию»." icon="swap" />
              ) : (
                recent.map((m) => (
                  <div key={m.id} className="list-row">
                    <span className={`list-ico ${m.type === "IN" ? "in" : "out"}`}>
                      <Icon name={m.type === "IN" ? "arrowDown" : "arrowUp"} size={17} />
                    </span>
                    <span className="list-main">
                      <b>{m.product.name}</b>
                      <small>
                        {m.order ? `Заказ № ${m.order.number} · ${m.user.name}` : `${m.type === "IN" ? "Приход" : "Расход"} · ${m.user.name}`}
                      </small>
                    </span>
                    <span className="list-side">
                      <b className={m.type === "IN" ? "qty-in" : "qty-out"}>
                        {m.type === "IN" ? "+" : "−"}{m.quantity} {m.product.unit}
                      </b>
                      <small>{fmtTime(m.createdAt)}</small>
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
                <h2>Заказы в работе</h2>
                <p>{ordersWord(activeCount)} · материалы списываются на заказ</p>
              </div>
              <div className="right"><Link href="/orders" className="btn btn-sm">Все заказы</Link></div>
            </div>
            <div className="list" style={{ marginTop: 10 }}>
              {orders.length === 0 ? (
                <Empty title="Активных заказов нет" text="Создайте заказ, чтобы привязывать к нему расход материалов." icon="orders" action={<Link href="/orders" className="btn btn-sm btn-soft">Создать заказ</Link>} />
              ) : (
                orders.map((o) => (
                  <Link key={o.id} href={`/orders/${o.id}`} className="list-row">
                    <span className="list-ico"><Icon name="orders" size={17} /></span>
                    <span className="list-main">
                      <b>№ {o.number} · {o.clientName}</b>
                      <small>{o.dueDate ? `Срок ${fmtDate(o.dueDate)}` : "Срок не задан"} · {movesWord(o._count.movements)}</small>
                    </span>
                    <span className="list-side">
                      <Badge tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status] ?? o.status}</Badge>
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
            <h3>Ваш склад в Telegram</h3>
            <p>Приход и расход — в привычном мессенджере. Кнопки вместо печатания.</p>
            <a className="btn" href={botUrl} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
              Открыть бота <Icon name="chevronRight" size={15} />
            </a>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}>
              <h2>Сегодня в цифрах</h2>
            </div>
            <div className="kv">
              <dt>Приходов</dt><dd>{inToday}</dd>
              <dt>Расходов</dt><dd>{outToday}</dd>
              <dt>Всего движений</dt><dd>{today.length}</dd>
              <dt>Позиций ниже порога</dt><dd><Badge tone={low.length ? "warn" : "success"}>{low.length}</Badge></dd>
              <dt>Стоимость остатка</dt><dd>{fmtMoneyShort(stockValue)}</dd>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
