import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import {
  changePasswordAction,
  linkTelegramAction,
  unlinkTelegramAction,
  updateCompanyAction,
  updatePrefsAction,
  updateProfileAction,
  updateReportAction,
} from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { Badge, Notice, PageHead } from "@/components/ui";
import { fmtDateTime, str } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { localizeMessage } from "@/lib/messages";
import { FORECAST_RULE_TEXT, validateForecastSettings } from "@/lib/settings";
import { appTimezone } from "@/lib/time";
import { botDeepLink, botUrl } from "@/lib/telegram";
import { getLocale } from "@/lib/locale";
import { dict } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].settings;
  const c = dict[locale].common;
  const sp = await searchParams;
  const linkCode = str(sp.link);

  const [company, user, products, users] = await Promise.all([
    prisma.company.findUnique({ where: { id: u.companyId } }),
    prisma.user.findUnique({
      where: { id: u.id },
      select: {
        name: true,
        phone: true,
        passwordHash: true,
        telegramLinks: { orderBy: { createdAt: "asc" } },
      },
    }),
    prisma.product.findMany({ where: { companyId: u.companyId, isArchived: false }, select: { category: true } }),
    prisma.user.count({ where: { companyId: u.companyId } }),
  ]);
  if (!company || !user) return null;
  const locale = await getLocale(company.language);
  const billingText = dict[locale].billing;
  const myLinks = user.telegramLinks;

  const categories = [...new Set(products.map((p) => p.category || c.other))].sort((a, b) => a.localeCompare(b, locale));
  const owner = u.role === "owner";
  const deepLink = linkCode ? botDeepLink(linkCode) : "";
  const timezone = appTimezone();
  let forecastError = "";
  try {
    validateForecastSettings({
      forecastDays: company.forecastDays,
      lowDays: company.lowDays,
      staleDays: company.staleDays,
    });
  } catch (error) {
    // ту же функцию использует серверное действие при сохранении формы
    forecastError = localizeMessage(error instanceof Error ? error.message : d.forecastError, locale);
  }

  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle} />
      <Flash sp={searchParams} locale={locale} />

      {!owner ? <Notice tone="warn">{d.ownerOnly}</Notice> : null}

      <div className="two-col">
        <div className="grid">
          <section className="card">
            <div className="card-head"><div><h2>{d.profileTitle}</h2><p>{d.profileLead}</p></div></div>
            <div className="card-body">
              <form action={updateProfileAction} className="form">
                <div className="form-row">
                  <div className="field">
                    <label>{d.nameLabel}</label>
                    <input className="input" name="name" defaultValue={user.name} required />
                  </div>
                  <div className="field">
                    <label>{d.phoneLabel}</label>
                    <input className="input" name="phone" type="tel" defaultValue={user.phone ?? ""} placeholder="+998 90 000 00 00" required />
                  </div>
                </div>
                <div><button className="btn btn-primary">{d.saveProfile}</button></div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>{d.companyTitle}</h2><p>{d.companyLead}</p></div></div>
            <div className="card-body">
              <form action={updateCompanyAction} className="form">
                <div className="field">
                  <label>{d.companyLabel}</label>
                  <input className="input" name="company" defaultValue={company.name} disabled={!owner} required />
                </div>
                <div><button className="btn btn-primary" disabled={!owner}>{d.save}</button></div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><div><h2>{d.prefsTitle}</h2><p>{d.prefsLead}</p></div></div>
            <div className="card-body">
              <form action={updatePrefsAction} className="form">
                <div className="form-row">
                  <div className="field">
                    <label>{d.botLangLabel}</label>
                    <select className="select" name="language" defaultValue={company.language} disabled={!owner}>
                      <option value="ru">{d.ruLabel}</option>
                      <option value="uz">{d.uzLabel}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{d.reportTimeLabel}</label>
                    <input className="input" name="reportTime" type="time" defaultValue={company.reportTime} disabled={!owner} />
                  </div>
                </div>
                <div className="form-row three">
                  <div className="field">
                    <label>{d.lowDaysLabel}</label>
                    <input className="input" name="lowDays" type="number" min={1} step={1} defaultValue={company.lowDays} disabled={!owner} required />
                  </div>
                  <div className="field">
                    <label>{d.forecastDaysLabel}</label>
                    <input className="input" name="forecastDays" type="number" min={1} step={1} defaultValue={company.forecastDays} disabled={!owner} required />
                  </div>
                  <div className="field">
                    <label>{d.staleDaysLabel}</label>
                    <input className="input" name="staleDays" type="number" min={1} step={1} defaultValue={company.staleDays} disabled={!owner} required />
                  </div>
                </div>
                <p className="small muted">{d.ruleLabel} {locale === "uz" ? d.forecastRuleText : FORECAST_RULE_TEXT}.</p>
                {forecastError ? <Notice tone="warn">{forecastError}</Notice> : null}
                <label style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13.5 }}>
                  <input type="checkbox" name="morningReport" defaultChecked={company.morningReport} disabled={!owner} />
                  {d.morningReportLabel}
                </label>
                <p className="small muted">{d.timezoneText.replace("{timezone}", timezone)}</p>
                <div><button className="btn btn-primary" disabled={!owner}>{d.savePrefs}</button></div>
              </form>
            </div>
          </section>

          <section className="card" id="monthly-report">
            <div className="card-head"><div><h2>{d.monthlyTitle}</h2><p>{d.monthlyLead}</p></div></div>
            <div className="card-body">
              <form action={updateReportAction} className="form">
                <label style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 13.5 }}>
                  <input type="checkbox" name="reportEnabled" defaultChecked={company.reportEnabled} disabled={!owner} />
                  {d.monthlyEnabledLabel}
                </label>
                <div className="form-row">
                  <div className="field">
                    <label>{d.reportDayLabel}</label>
                    <select className="select" name="reportDay" defaultValue={company.reportDay === 0 ? "last" : String(company.reportDay)} disabled={!owner}>
                      {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
                        <option key={day} value={day}>{day}</option>
                      ))}
                      <option value="last">{d.lastDay}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>{d.reportHourLabel.replace("{timezone}", timezone)}</label>
                    <input className="input" name="reportHour" type="number" min={0} max={23} defaultValue={company.reportHour} disabled={!owner} />
                  </div>
                </div>
                <p className="small muted">{d.monthlyText}</p>
                <div><button className="btn btn-primary" disabled={!owner}>{d.saveReport}</button></div>
              </form>
            </div>
          </section>

          <section className="card" id="security">
            <div className="card-head"><div><h2>{d.securityTitle}</h2><p>{d.securityLead}</p></div></div>
            <div className="card-body">
              {user.passwordHash ? (
                <form action={changePasswordAction} className="form">
                  <div className="field">
                    <label>{d.currentPassword}</label>
                    <input className="input" name="current" type="password" autoComplete="current-password" required />
                  </div>
                  <div className="form-row">
                    <div className="field">
                      <label>{d.newPassword}</label>
                      <input className="input" name="next" type="password" minLength={6} autoComplete="new-password" required />
                    </div>
                    <div className="field">
                      <label>{d.repeatPassword}</label>
                      <input className="input" name="repeat" type="password" minLength={6} autoComplete="new-password" required />
                    </div>
                  </div>
                  <div><button className="btn btn-primary">{d.changePassword}</button></div>
                </form>
              ) : (
                <Notice tone="warn">{d.noPasswordNotice}</Notice>
              )}
            </div>
          </section>
        </div>

        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 14px" }}><h2>{d.summaryTitle}</h2></div>
            <dl className="kv">
              <dt>{d.dtCompany}</dt><dd>{company.name}</dd>
              <dt>{d.dtStaff}</dt><dd>{users}</dd>
              <dt>{d.dtProducts}</dt><dd>{products.length}</dd>
              <dt>{d.dtCategories}</dt><dd>{categories.length}</dd>
              <dt>{d.dtBot}</dt><dd>{process.env.TELEGRAM_BOT_TOKEN ? <Badge tone="success">{d.dtConfigured}</Badge> : <Badge tone="warn">{d.dtNoToken}</Badge>}</dd>
              <dt>{d.dtMyTg}</dt><dd>{myLinks.length > 0 ? <Badge tone="success">{d.dtLinked}</Badge> : <Badge tone="neutral">{d.dtNotLinked}</Badge>}</dd>
              <dt>{d.dtLanguage}</dt><dd>{company.language === "uz" ? d.uzLabel : d.ruLabel}</dd>
            </dl>
          </section>

          <section className="card card-pad" id="telegram">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.myTgTitle}</h2></div>
            {myLinks.length > 0 ? (
              <>
                <p className="small muted">
                  {owner ? d.ownerTgText : d.workerTgText}{" "}
                  {d.lastReport} {company.lastReportAt ? fmtDateTime(company.lastReportAt, locale) : d.notSent}.
                </p>
                <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
                  {myLinks.map((link) => (
                    <div key={link.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <div>
                        <div className="strong">Telegram ID {link.telegramId}</div>
                        <div className="small muted">{d.linkedAt} {fmtDateTime(link.createdAt, locale)}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {link.isActive ? <Badge tone="success">{d.active}</Badge> : <Badge tone="neutral">{d.inactive}</Badge>}
                        <form action={unlinkTelegramAction}>
                          <input type="hidden" name="linkId" value={link.id} />
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="back" value="/settings" />
                          <button className="btn btn-sm btn-ghost">{d.unlink}</button>
                        </form>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="small muted">
                {d.linkLead}{owner ? d.linkOwnerSuffix : ""}.
              </p>
            )}

            {linkCode ? (
              <div className="notice" style={{ marginTop: 12, display: "block" }}>
                <div>{d.linkHint.replace("{code}", linkCode)}</div>
                {deepLink ? (
                  <div style={{ marginTop: 10 }}>
                    <a className="btn btn-sm btn-primary" href={deepLink} target="_blank" rel="noreferrer">
                      <Icon name="send" size={15} /> {d.openBotLink}
                    </a>
                  </div>
                ) : null}
              </div>
            ) : null}
            <form action={linkTelegramAction} style={{ marginTop: 12 }}>
              <button className="btn btn-soft"><Icon name="link" size={15} /> {myLinks.length > 0 ? d.linkMoreBtn : d.linkBtn}</button>
            </form>
            {!botUrl() ? (
              <p className="small muted" style={{ marginTop: 10 }}>{d.noBotEnv}</p>
            ) : null}
          </section>

          {owner ? (
            <section className="card card-pad" id="billing">
              <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{billingText.settingsCardTitle}</h2></div>
              <p className="small muted">{billingText.settingsCardText}</p>
              <div style={{ marginTop: 12 }}>
                <a className="btn btn-soft" href="/tariff"><Icon name="tag" size={15} /> {billingText.openTariff}</a>
              </div>
            </section>
          ) : null}

          {owner ? (
            <section className="card card-pad">
              <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.accountsTitle}</h2></div>
              <p className="small muted">{d.accountsText}</p>
              <div style={{ marginTop: 12 }}>
                <a className="btn btn-soft" href="/staff"><Icon name="users" size={15} /> {d.openStaff}</a>
              </div>
            </section>
          ) : null}

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.categoriesTitle}</h2></div>
            <div className="chips">
              {categories.length === 0 ? <span className="small muted">{d.noCategories}</span> : categories.map((cat) => <span key={cat} className="chip plain">{cat}</span>)}
            </div>
            <p className="small muted" style={{ marginTop: 12 }}>{d.categoriesHint}</p>
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}><h2>{d.telegramTitle}</h2></div>
            <p className="small muted">{d.telegramText}</p>
            <div style={{ marginTop: 12 }}>
              <a className="btn btn-soft" href={botUrl() || "/help"}><Icon name="send" size={15} /> {d.openBot}</a>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
