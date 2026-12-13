import Link from "next/link";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

const STEPS = [
  { title: "Добавьте товары", text: "Название, код, категория, единица измерения и минимальный остаток. Начальный остаток можно ввести сразу.", href: "/products", cta: "Товары и остатки" },
  { title: "Заведите заказы", text: "Номер, клиент и срок. Активные заказы доступны сотрудникам при списании материалов.", href: "/orders", cta: "Заказы" },
  { title: "Пригласите команду", text: "Владелец создаёт приглашение, сотрудник отправляет боту /start КОД и получает доступ.", href: "/staff", cta: "Сотрудники" },
  { title: "Работайте через бота", text: "Приход, расход под заказ и остатки — в Telegram. Те же действия доступны в веб-панели.", href: "/new", cta: "Новая операция" },
];

export default async function Page() {
  await need();
  return (
    <>
      <PageHead title="Помощь" subtitle="Коротко о том, как устроен учёт и что делать в первую очередь." />

      <div className="two-col">
        <div className="grid">
          {STEPS.map((s, i) => (
            <section key={s.title} className="card card-pad">
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <span className="product-emoji" style={{ width: 42, height: 42, borderRadius: 11 }}><b>{i + 1}</b></span>
                <div style={{ flex: 1 }}>
                  <div className="strong">{s.title}</div>
                  <p className="small muted" style={{ marginTop: 4 }}>{s.text}</p>
                  <Link href={s.href} className="btn btn-sm btn-soft" style={{ marginTop: 12 }}>{s.cta} <Icon name="chevronRight" size={14} /></Link>
                </div>
              </div>
            </section>
          ))}
        </div>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Как считается остаток</h2></div>
            <p className="small muted">
              Остаток не редактируется вручную: он складывается из истории движений — приходы минус расходы.
              Поэтому всегда видно, откуда взялась цифра. Ошибочная запись не удаляется, а исправляется встречной записью.
            </p>
          </section>
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Роли</h2></div>
            <dl className="kv">
              <dt>Владелец</dt><dd>Всё: отчёты, товары, заказы, команда</dd>
              <dt>Кладовщик</dt><dd>Приход, расход, остатки</dd>
              <dt>Производство</dt><dd>Расход под заказ, остатки</dd>
              <dt>Менеджер</dt><dd>Заказы и расход</dd>
            </dl>
          </section>
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Нужна помощь?</h2></div>
            <p className="small muted">Напишите владельцу компании — он управляет доступами и настройками.</p>
            <Link href="/settings" className="btn btn-sm" style={{ marginTop: 12 }}>Настройки</Link>
          </section>
        </div>
      </div>
    </>
  );
}
