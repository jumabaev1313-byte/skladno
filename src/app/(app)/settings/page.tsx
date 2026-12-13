import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import {
  changePasswordAction,
  linkTelegramAction,
  unlinkTelegramAction,
  updateCompanyAction,
  updatePrefsAction,
  updateProfileAction,
} from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Badge, Notice, PageHead } from "@/components/ui";
import { fmtDateTime, str } from "@/lib/format";
import { appTimezone } from "@/lib/time";
import { botDeepLink, botUrl } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  const sp = await searchParams;
  const linkCode = str(sp.link);

  const [company, user, products, users] = await Promise.all([
    prisma.company.findUnique({ where: { id: u.companyId } }),
    prisma.user.findUnique({ where: { id: u.id }, select: { name: true, phone: true, passwordHash: true, telegramId: true } }),
    prisma.product.findMany({ where: { companyId: u.companyId, isArchived: false }, select: { category: true } }),
    prisma.user.count({ where: { companyId: u.companyId } }),
  ]);
  if (!company || !user) return null;

  const categories = [...new Set(products.map((p) => p.category || "Другое"))].sort((a, b) => a.localeCompare(b, "ru"));
  const owner = u.role === "owner";
  const deepLink = linkCode ? botDeepLink(linkCode) : "";
  const timezone = appTimezone();

  return (
    <>
      <PageHead title="Настройки" subtitle="Профиль, безопасность, компания и уведомления владельца." />
      <Flash sp={searchParams} />

      {!owner ? <Notice tone="warn">Настройки компании и уведомлений может менять только владелец.</Notice> : null}

      <div className="two-col">
        <div className="grid">
          <section className="card">
            <div className="card-head"><div><h2>Профиль</h2><p>Имя и телефон, по которым вы входите в панель.</p></div></div>
            <div className="card-body">
              <form action={updateProfileAction} className="form">
                <div className="form-row">
                  <div className="field">
                    <label>Имя</label>
                    <input className="input" name="name" defaultValue={user.name} required />
                  </div>
                  <div className="field">
                    <label>Телефон для входа</label>
                    <input className="input" name="phone" type="tel" defaultValue={user.phone ?? ""} placeholder="+998 90 000 00 00" required />
                  </div>
                </div>
                <div><button className="btn btn-primary">Сохранить профиль</button></div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Компания</h2><p>Название видно сотрудникам в боте и веб-панели.</p></div></div>
            <div className="card-body">
              <form action={updateCompanyAction} className="form">
                <div className="field">
                  <label>Название компании</label>
                  <input className="input" name="company" defaultValue={company.name} disabled={!owner} required />
                </div>
                <div><button className="btn btn-primary" disabled={!owner}>Сохранить</button></div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>Интерфейс и уведомления</h2><p>Язык бота и утренняя сводка владельцу в Telegram.</p></div></div>
            <div className="card-body">
              <form action={updatePrefsAction} className="form">
                <div className="form-row">
                  <div className="field">
                    <label>Язык бота</label>
                    <select className="select" name="language" defaultValue={company.language} disabled={!owner}>
                      <option value="ru">Русский</option>
                      <option value="uz">Oʻzbekcha</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Время утренней сводки</label>
                    <input className="input" name="reportTime" type="time" defaultValue={company.reportTime} disabled={!owner} />
                  </div>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13.5 }}>
                  <input type="checkbox" name="morningReport" defaultChecked={company.morningReport} disabled={!owner} />
                  Присылать владельцу утреннюю сводку в Telegram
                </label>
                <p className="small muted">
                  Часовой пояс: {timezone}. Сводка уходит один раз в день после указанного времени.
                </p>
                <div><button className="btn btn-primary" disabled={!owner}>Сохранить настройки</button></div>
              </form>
            </div>
          </section>

          <section className="card" id="security">
            <div className="card-head"><div><h2>Безопасность</h2><p>Смена пароля для входа в панель.</p></div></div>
            <div className="card-body">
              {user.passwordHash ? (
                <form action={changePasswordAction} className="form">
                  <div className="field">
                    <label>Текущий пароль</label>
                    <input className="input" name="current" type="password" autoComplete="current-password" required />
                  </div>
                  <div className="form-row">
                    <div className="field">
                      <label>Новый пароль</label>
                      <input className="input" name="next" type="password" minLength={6} autoComplete="new-password" required />
                    </div>
                    <div className="field">
                      <label>Повторите новый пароль</label>
                      <input className="input" name="repeat" type="password" minLength={6} autoComplete="new-password" required />
                    </div>
                  </div>
                  <div><button className="btn btn-primary">Изменить пароль</button></div>
                </form>
              ) : (
                <Notice tone="warn">У этого аккаунта нет пароля — вход только через Telegram. Владелец может задать пароль в разделе «Сотрудники».</Notice>
              )}
            </div>
          </section>
        </div>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 14px" }}><h2>Сводка</h2></div>
            <dl className="kv">
              <dt>Компания</dt><dd>{company.name}</dd>
              <dt>Сотрудников</dt><dd>{users}</dd>
              <dt>Товаров</dt><dd>{products.length}</dd>
              <dt>Категорий</dt><dd>{categories.length}</dd>
              <dt>Telegram-бот</dt><dd>{process.env.TELEGRAM_BOT_TOKEN ? <Badge tone="success">Настроен</Badge> : <Badge tone="warn">Токен не задан</Badge>}</dd>
              <dt>Мой Telegram</dt><dd>{user.telegramId ? <Badge tone="success">Привязан</Badge> : <Badge tone="neutral">Не привязан</Badge>}</dd>
              <dt>Язык</dt><dd>{company.language === "uz" ? "Oʻzbekcha" : "Русский"}</dd>
            </dl>
          </section>

          {owner ? (
            <section className="card card-pad" id="telegram">
              <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Telegram владельца</h2></div>
              {user.telegramId ? (
                <>
                  <p className="small muted">
                    Утренняя сводка и уведомления о низком остатке приходят в этот Telegram.
                    Последняя сводка: {company.lastReportAt ? fmtDateTime(company.lastReportAt) : "ещё не отправлялась"}.
                  </p>
                  <form action={unlinkTelegramAction} style={{ marginTop: 12 }}>
                    <input type="hidden" name="userId" value={u.id} />
                    <input type="hidden" name="back" value="/settings" />
                    <button className="btn btn-sm">Отвязать Telegram</button>
                  </form>
                </>
              ) : (
                <>
                  <p className="small muted">
                    Привяжите Telegram, чтобы получать утреннюю сводку и предупреждения о низком остатке.
                  </p>
                  {linkCode ? (
                    <div className="notice" style={{ marginTop: 12, display: "block" }}>
                      <div>
                        Отправьте боту команду <code style={{ fontWeight: 700 }}>/start {linkCode}</code>.
                        Код действует 15 минут.
                      </div>
                      {deepLink ? (
                        <div style={{ marginTop: 10 }}>
                          <a className="btn btn-sm btn-primary" href={deepLink} target="_blank" rel="noreferrer">
                            <Icon name="send" size={15} /> Открыть бота и привязать
                          </a>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <form action={linkTelegramAction} style={{ marginTop: 12 }}>
                    <button className="btn btn-soft"><Icon name="link" size={15} /> Привязать Telegram</button>
                  </form>
                  {!botUrl() ? (
                    <p className="small muted" style={{ marginTop: 10 }}>
                      Чтобы появилась кнопка перехода, задайте NEXT_PUBLIC_BOT_URL в .env и пересоберите проект.
                    </p>
                  ) : null}
                </>
              )}
            </section>
          ) : null}

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Категории склада</h2></div>
            <div className="chips">
              {categories.length === 0 ? <span className="small muted">Категорий пока нет.</span> : categories.map((c) => <span key={c} className="chip plain">{c}</span>)}
            </div>
            <p className="small muted" style={{ marginTop: 12 }}>Категория задаётся при добавлении или редактировании товара.</p>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>Telegram</h2></div>
            <p className="small muted">Сотрудники работают через бота. Вход — только по приглашению владельца, роль проверяется на каждое действие.</p>
            <div style={{ marginTop: 12 }}>
              <a className="btn btn-soft" href={botUrl() || "/help"}><Icon name="send" size={15} /> Открыть бота</a>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
