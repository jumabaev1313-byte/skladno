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
import { fmtDate, fmtDateTime, pluralWord } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { botDeepLink, botUrl } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].staff;
  const c = dict[locale].common;
  const roleLabel = (role: string) => c.roleLabel[role as keyof typeof c.roleLabel] ?? role;
  const roleTones = { owner: "success", warehouse: "info", manager: "neutral", production: "neutral" } as const;
  const roleIcons = { owner: "shield", warehouse: "box", manager: "orders", production: "layers" } as const;

  if (u.role !== "owner") {
    return (
      <>
        <PageHead title={d.title} subtitle={d.shortSubtitle} />
        <Notice tone="warn">{d.ownerOnly}</Notice>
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
      <PageHead title={d.title} subtitle={d.subtitle}>
        <a href="#invite" className="btn btn-soft"><Icon name="plus" size={18} /> {d.inviteBtn}</a>
      </PageHead>

      <Flash sp={searchParams} locale={locale} />

      <div className="grid stats" style={{ marginBottom: 16 }}>
        <div className="card stat-card"><div className="top"><span>{d.statActive}</span><Icon name="users" size={17} className="ico" /></div><div className="value">{staff.length}</div><div className="hint">{d.statActiveHint}</div></div>
        <div className="card stat-card"><div className="top"><span>{d.statWaiting}</span><Icon name="clock" size={17} className="ico" /></div><div className="value">{invites.length}</div><div className="hint">{d.statWaitingHint}</div></div>
        <div className="card stat-card"><div className="top"><span>{d.statWeb}</span><Icon name="shield" size={17} className="ico" /></div><div className="value">{staff.filter((s) => s.passwordHash).length}</div><div className="hint">{d.statWebHint}</div></div>
        <div className="card stat-card"><div className="top"><span>{d.statTg}</span><Icon name="send" size={17} className="ico" /></div><div className="value">{staff.filter((s) => s.telegramLinks.length > 0).length}</div><div className="hint">{d.statTgHint}</div></div>
      </div>

      <section className="card">
        <div className="card-head"><div><h2>{d.teamTitle}</h2><p>{pluralWord(staff.length, c.words.workers, locale)} · {d.teamLead}</p></div></div>
        <div className="table-wrap cards-mobile" style={{ marginTop: 10 }}>
          <table className="table-cards">
            <thead><tr><th>{d.thEmployee}</th><th>{d.thRole}</th><th>{d.thAccess}</th><th>{d.thLast}</th><th className="right">{d.thActions}</th></tr></thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id}>
                  <td data-label={d.thEmployee}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="avatar sm">{s.name.trim().charAt(0).toUpperCase()}</span>
                      <div>
                        <div className="strong">{s.name}</div>
                        <div className="small muted">{s.phone || (s.telegramLinks.length > 0 ? c.bot : d.noContacts)}</div>
                      </div>
                    </div>
                  </td>
                  <td data-label={d.thRole}><StatusBadge tone={s.role === "owner" ? "success" : "neutral"} label={roleLabel(s.role)} icon={s.role === "owner" ? "shield" : "user"} /></td>
                  <td data-label={d.thAccess}>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                      {s.telegramLinks.map((link) => (
                        <StatusBadge key={link.id} tone="success" label={`Telegram ${link.telegramId}`} icon="send" />
                      ))}
                      {s.passwordHash ? <StatusBadge tone="info" label={d.webAccessBadge} icon="globe" /> : null}
                      {s.telegramLinks.length === 0 && !s.passwordHash ? <StatusBadge tone="warn" label={d.noAccessBadge} icon="alert" /> : null}
                    </div>
                  </td>
                  <td data-label={d.thLast} className="muted small">{last.get(s.id) ? fmtDateTime(last.get(s.id), locale) : "—"}</td>
                  <td data-label={d.thActions} className="right">
                    <div className="table-actions">
                      {s.telegramLinks.map((link) => (
                        <form action={unlinkTelegramAction} key={link.id}>
                          <input type="hidden" name="linkId" value={link.id} />
                          <input type="hidden" name="userId" value={s.id} />
                          <input type="hidden" name="back" value="/staff" />
                          <button className="btn btn-sm" title={`${d.unlinkTgHint} ${link.telegramId}`}>
                            {d.unlinkTg}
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

      <div className="section-title"><h2>{d.rolesTitle}</h2></div>
      <div className="four-col">
        {d.roleCards.map((role, i) => {
          const key = (["owner", "warehouse", "manager", "production"] as const)[i];
          return (
            <div className="card card-pad" key={key}>
              <StatusBadge tone={roleTones[key]} label={role.title} icon={roleIcons[key]} />
              <p className="small muted" style={{ marginTop: 10 }}>{role.text}</p>
            </div>
          );
        })}
      </div>

      <details className="panel" id="web-access" style={{ marginTop: 16 }}>
        <summary><Icon name="shield" size={16} /> <span className="chev">▶</span> {d.webAccessTitle}</summary>
        <div className="panel-body">
          <form action={setStaffCredentialsAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label>{d.employeeLabel}</label>
                <select className="select" name="userId" defaultValue="" required>
                  <option value="" disabled>{d.selectEmployee}</option>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name} — {roleLabel(s.role)}</option>)}
                </select>
              </div>
              <div className="field">
                <label>{d.phoneLabel}</label>
                <input className="input" name="phone" type="tel" placeholder="+998 90 000 00 00" required />
              </div>
              <div className="field">
                <label>{d.passwordLabel}</label>
                <input className="input" name="password" type="password" minLength={6} placeholder={d.passwordPlaceholder} autoComplete="new-password" required />
              </div>
            </div>
            <Notice icon="shield">{d.webAccessNotice}</Notice>
            <div><button className="btn btn-soft" type="submit">{d.saveAccess}</button></div>
          </form>
        </div>
      </details>

      <details className="panel" id="invite" style={{ marginTop: 16 }}>
        <summary><Icon name="plus" size={16} /> <span className="chev">▶</span> {d.inviteTitle}</summary>
        <div className="panel-body">
          <form action={inviteAction} className="form">
            <div className="form-row three">
              <div className="field">
                <label>{d.nameLabel}</label>
                <input className="input" name="name" placeholder={d.namePlaceholder} required />
              </div>
              <div className="field">
                <label>{d.roleLabel}</label>
                <select className="select" name="role" defaultValue="warehouse">
                  <option value="warehouse">{d.roleOptions.warehouse}</option>
                  <option value="manager">{d.roleOptions.manager}</option>
                  <option value="production">{d.roleOptions.production}</option>
                </select>
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <button className="btn btn-soft" type="submit">{d.createInvite}</button>
              </div>
            </div>
            <Notice icon="send">{d.inviteNotice}</Notice>
          </form>
        </div>
      </details>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div><h2>{d.waitingTitle}</h2><p>{d.waitingLead}</p></div></div>
        {invites.length === 0 ? (
          <Empty title={d.noInvitesTitle} text={d.noInvitesText} icon="link" />
        ) : (
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>{d.thName}</th><th>{d.thRole}</th><th>{d.thSend}</th><th>{d.thValidUntil}</th><th /></tr></thead>
              <tbody>
                {invites.map((i) => {
                  const link = botDeepLink(i.code);
                  return (
                    <tr key={i.id}>
                      <td className="strong">{i.name}</td>
                      <td>{roleLabel(i.role)}</td>
                      <td>
                        <code style={{ background: "var(--green-50)", padding: "3px 8px", borderRadius: 6, color: "var(--green)" }}>/start {i.code}</code>
                        {hasBot && link ? (
                          <a className="btn btn-sm btn-ghost" href={link} target="_blank" rel="noreferrer" style={{ marginLeft: 6 }}>{c.open}</a>
                        ) : null}
                      </td>
                      <td className="muted small num">{fmtDate(i.expiresAt, locale)}</td>
                      <td className="right">
                        <form action={deleteInviteAction}>
                          <input type="hidden" name="id" value={i.id} />
                          <button className="btn btn-sm btn-ghost">{d.cancelInvite}</button>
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
