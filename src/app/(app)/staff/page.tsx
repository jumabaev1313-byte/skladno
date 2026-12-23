import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import {
  deleteInviteAction,
  inviteAction,
  setStaffCredentialsAction,
  unlinkTelegramAction,
} from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { ROLE_LABEL, fmtDate, fmtDateTime, workersWord } from "@/lib/format";
import { botDeepLink, botUrl } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const ROLE_CARDS = [
  { key: "owner", title: "01 Владелец", tone: "success" as const, text: "Все данные и отчёты. Управление товарами, командой, доступами и настройками." },
  { key: "warehouse", title: "02 Кладовщик", tone: "info" as const, text: "Приход и расход, остатки, работа со складом — в панели и в боте." },
  { key: "manager", title: "03 Менеджер", tone: "neutral" as const, text: "Заказы, статусы и списание материалов. Без управления сотрудниками." },
  { key: "production", title: "04 Производство", tone: "neutral" as const, text: "Расход материалов под заказ и просмотр нужных остатков." },
];

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  if (u.role !== "owner") {
    return (
      <>
        <PageHead title="Сотрудники" subtitle="Приглашения и доступы к складу." />
        <Notice tone="warn">Раздел доступен только владельцу компании.</Notice>
      </>
    );
  }

  const [staff, invites, lastMoves] = await Promise.all([
    prisma.user.findMany({
      where: { companyId: u.companyId },
      include: { telegramLinks: { orderBy: [{ isActive: "desc" }, { createdAt: "asc" }] } },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    }),
    prisma.invitation.findMany({ where: { companyId: u.companyId, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { expiresAt: "desc" } }),
    prisma.movement.groupBy({ by: ["userId"], where: { companyId: u.companyId }, _max: { createdAt: true } }),
  ]);
  const last = new Map(lastMoves.map((x) => [x.userId, x._max.createdAt]));
  const hasBot = Boolean(botUrl());

  return (
    <>
      <PageHead title="Сотрудники" subtitle="Приглашайте команду и управляйте доступом к складу.">
        <a href="#invite" className="btn btn-soft"><Icon name="plus" size={18} /> Пригласить сотрудника</a>
      </PageHead>

      <Flash sp={searchParams} />

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <div className="card stat-card"><div className="top"><span>Активных сотрудников</span><Icon name="users" size={17} className="ico" /></div><div className="value">{staff.length}</div><div className="hint">Включая владельца</div></div>
        <div className="card stat-card"><div className="top"><span>Ожидают принятия</span><Icon name="clock" size={17} className="ico" /></div><div className="value">{invites.length}</div><div className="hint">Приглашения в Telegram</div></div>
        <div className="card stat-card"><div className="top"><span>Веб-доступ</span><Icon name="shield" size={17} className="ico" /></div><div className="value">{staff.filter((s) => s.passwordHash).length}</div><div className="hint">Могут войти по телефону</div></div>
        <div className="card stat-card"><div className="top"><span>Telegram привязан</span><Icon name="send" size={17} className="ico" /></div><div className="value">{staff.filter((s) => s.telegramLinks.length > 0).length}</div><div className="hint">Работают через бота</div></div>
      </div>

      <section className="card">
        <div className="card-head"><div><h2>Команда</h2><p>{workersWord(staff.length)} · доступ только по приглашению</p></div></div>
        <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
          <table className="table-cards">
            <thead><tr><th>Сотрудник</th><th>Роль</th><th>Доступ</th><th>Последнее действие</th><th className="right">Действия</th></tr></thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td data-label="Сотрудник">
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="avatar sm">{s.name.trim().charAt(0).toUpperCase()}</span>
                      <div>
                        <div className="strong">{s.name}</div>
                        <div className="small muted">{s.phone || (s.telegramLinks.length > 0 ? "Telegram" : "Без контактов")}</div>
                      </div>
                    </div>
                  </td>
                  <td data-label="Роль"><StatusBadge tone={s.role === "owner" ? "success" : "neutral"} label={ROLE_LABEL[s.role] ?? s.role} icon={s.role === "owner" ? "shield" : "user"} /></td>
                  <td data-label="Доступ">
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                      {s.telegramLinks.map((link) => (
                        <StatusBadge key={link.id} tone="success" label={`Telegram ${link.telegramId}`} icon="send" />
                      ))}
                      {s.passwordHash ? <StatusBadge tone="info" label="Веб-доступ" icon="globe" /> : null}
                      {s.telegramLinks.length === 0 && !s.passwordHash ? <StatusBadge tone="warn" label="Нет доступа" icon="alert" /> : null}
                    </div>
                  </td>
                  <td data-label="Последнее действие" className="muted small">{last.get(s.id) ? fmtDateTime(last.get(s.id)) : "—"}</td>
                  <td data-label="Действия" className="right">
                    <div className="table-actions">
                      {s.telegramLinks.map((link) => (
                        <form action={unlinkTelegramAction} key={link.id}>
                          <input type="hidden" name="linkId" value={link.id} />
                          <input type="hidden" name="userId" value={s.id} />
                          <input type="hidden" name="back" value="/staff" />
                          <button className="btn btn-sm" title={`Отвязать Telegram ${link.telegramId}`}>
                            Отвязать TG
                          </button>
                        </form>
                      ))}
                      {s.telegramLinks.length === 0 ? <span className="small muted">—</span> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="section-title"><h2>Кому что доступно</h2></div>
      <div className="four-col">
        {ROLE_CARDS.map((role) => (
          <div className="card card-pad" key={role.key}>
            <StatusBadge tone={role.tone} label={role.title} icon={role.key === "owner" ? "shield" : role.key === "warehouse" ? "box" : role.key === "manager" ? "orders" : "layers"} />
            <p className="small muted" style={{ marginTop: 10 }}>{role.text}</p>
          </div>
        ))}
      </div>

      <details className="panel" id="web-access" style={{ marginTop: 16 }}>
        <summary><Icon name="shield" size={16} /> <span className="chev">▶</span> Выдать доступ в веб-панель</summary>
        <div className="panel-body">
          <form action={setStaffCredentialsAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label>Сотрудник *</label>
                <select className="select" name="userId" defaultValue="" required>
                  <option value="" disabled>Выберите сотрудника</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name} — {ROLE_LABEL[s.role] ?? s.role}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Телефон для входа *</label>
                <input className="input" name="phone" type="tel" placeholder="+998 90 000 00 00" required />
              </div>
              <div className="field">
                <label>Пароль *</label>
                <input className="input" name="password" type="password" minLength={6} placeholder="Не короче 6 символов" autoComplete="new-password" required />
              </div>
            </div>
            <Notice icon="shield">Сотрудник сможет войти на сайте по этому телефону и паролю. Telegram-доступ остаётся отдельным.</Notice>
            <div><button className="btn btn-soft" type="submit">Сохранить доступ</button></div>
          </form>
        </div>
      </details>

      <details className="panel" id="invite" style={{ marginTop: 16 }}>
        <summary><Icon name="plus" size={16} /> <span className="chev">▶</span> Пригласить сотрудника</summary>
        <div className="panel-body">
          <form action={inviteAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label>Имя сотрудника *</label>
                <input className="input" name="name" placeholder="Например, Азиз Каримов" required />
              </div>
              <div className="field">
                <label>Роль *</label>
                <select className="select" name="role" defaultValue="warehouse">
                  <option value="warehouse">Кладовщик</option>
                  <option value="manager">Менеджер</option>
                  <option value="production">Производство</option>
                </select>
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <button className="btn btn-soft" type="submit">Создать приглашение</button>
              </div>
            </div>
            <Notice icon="send">Сотрудник открывает бота и отправляет <b>/start КОД</b>. Ссылка действует 3 дня.</Notice>
          </form>
        </div>
      </details>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div><h2>Ждут подключения</h2><p>Передайте сотруднику код или ссылку на бота.</p></div></div>
        {invites.length === 0 ? (
          <Empty title="Нет активных приглашений" text="Создайте приглашение — код появится здесь." icon="link" />
        ) : (
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Имя</th><th>Роль</th><th>Что отправить боту</th><th>Действует до</th><th /></tr></thead>
              <tbody>
                {invites.map((i) => {
                  const link = botDeepLink(i.code);
                  return (
                    <tr key={i.id}>
                      <td className="strong">{i.name}</td>
                      <td>{ROLE_LABEL[i.role] ?? i.role}</td>
                      <td>
                        <code style={{ background: "var(--green-50)", padding: "3px 8px", borderRadius: 6, color: "var(--green)" }}>/start {i.code}</code>
                        {hasBot && link ? (
                          <a className="btn btn-sm btn-ghost" href={link} target="_blank" rel="noreferrer" style={{ marginLeft: 6 }}>Открыть</a>
                        ) : null}
                      </td>
                      <td className="muted small num">{fmtDate(i.expiresAt)}</td>
                      <td className="right">
                        <form action={deleteInviteAction}>
                          <input type="hidden" name="id" value={i.id} />
                          <button className="btn btn-sm btn-ghost">Отменить</button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
