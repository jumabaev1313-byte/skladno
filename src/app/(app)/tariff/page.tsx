import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { getLocale } from "@/lib/locale";
import { dict } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { createPlanLinkAction, extendCompanyPlanAction } from "@/app/actions";
import { Flash, type SP } from "@/components/flash";
import { Badge, Empty, Notice, PageHead } from "@/components/ui";
import { CopyLinkButton } from "@/components/copy-link-button";
import { RevokeLinkButton } from "@/components/revoke-link-button";
import {
  consumeLinkRevealCookie,
  LINK_PLANS,
  listPlanLinksForAdmin,
  PLAN_LINK_TTL_DAYS,
  type PlanLinkStatus,
} from "@/lib/plan-links";
import {
  BILLING_CONTACTS_ENV,
  isMissingBillingColumnError,
  isPlatformAdmin,
  listCompaniesForBillingAdmin,
  listVisiblePlanPayments,
  methodLabel,
  PAYMENT_METHODS,
  planLabel,
  PLANS,
  tariffState,
} from "@/lib/billing";

export const dynamic = "force-dynamic";

export default async function TariffPage({
  searchParams,
}: {
  searchParams: SP;
}) {
  const u = await need();
  // Экран владельца компании: доступ проверяется на сервере, роль из сессии.
  if (u.role !== "owner") redirect("/dashboard");

  const sp = await searchParams;

  let migrationMissing = false;
  const company = await prisma.company
    .findUnique({
      where: { id: u.companyId },
      select: { id: true, name: true, language: true, plan: true, paidUntil: true, billingNote: true },
    })
    .catch(async (error) => {
      if (!isMissingBillingColumnError(error)) throw error;
      migrationMissing = true;
      const c = await prisma.company.findUnique({
        where: { id: u.companyId },
        select: { id: true, name: true, language: true },
      });
      return c ? { ...c, plan: "trial", paidUntil: null as Date | null, billingNote: null as string | null } : null;
    });
  if (!company) return null;

  const locale = await getLocale(company.language);
  const d = dict[locale].billing;
  const state = tariffState(company.paidUntil);
  const statusLabel =
    state === "expired" ? d.statusExpired : state === "expiring" ? d.statusExpiring : d.statusActive;

  // Компания видит только платежи своей компании (companyId строго из сессии).
  const payments = await listVisiblePlanPayments({ id: u.id, companyId: u.companyId });

  const contacts = String(process.env[BILLING_CONTACTS_ENV] ?? "").trim();
  const admin = isPlatformAdmin(u.id);

  // Список компаний для продления и ссылок формируется только для PLATFORM_ADMIN_IDS.
  const allCompanies = admin ? await listCompaniesForBillingAdmin(u.id) : [];
  // Cookie удаляется при первом обращении; код отдаётся только администратору, создавшему ссылку.
  const revealedCode = await consumeLinkRevealCookie(u.id);
  const links = admin ? await listPlanLinksForAdmin(u.id) : [];

  const statusText = (s: PlanLinkStatus) =>
    s === "pending" ? d.linkStatusPending
      : s === "used" ? d.linkStatusUsed
        : s === "expired" ? d.linkStatusExpired
          : d.linkStatusRevoked;
  const statusTone = (s: PlanLinkStatus): "success" | "neutral" | "warn" | "danger" =>
    s === "pending" ? "success" : s === "used" ? "neutral" : s === "expired" ? "warn" : "danger";

  const requestedCompany = typeof sp.company === "string" ? sp.company : "";
  const selectedCompanyId =
    allCompanies.find((c) => c.id === requestedCompany)?.id ?? company.id;

  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle} />
      <Flash sp={Promise.resolve(sp)} />

      {migrationMissing ? <Notice tone="warn">{d.migrationMissing}</Notice> : null}

      {state === "expiring" ? (
        <div style={{ marginBottom: 16 }}>
          <Notice tone="warn" icon="clock">
            {d.expiringBanner} {fmtDate(company.paidUntil, locale)}
          </Notice>
        </div>
      ) : null}

      {state === "expired" ? (
        <div style={{ marginBottom: 16 }}>
          <div className="flash err" role="alert" style={{ marginBottom: 0 }}>
            <span>{d.expiredBanner}</span>
          </div>
        </div>
      ) : null}

      <div className="two-col">
        <div className="grid">
          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 14px" }}>
              <h2>{d.currentPlan}</h2>
              <Badge tone={state === "active" ? "success" : state === "expiring" ? "warn" : "danger"}>
                {statusLabel}
              </Badge>
            </div>
            <dl className="kv">
              <dt>{d.currentPlan}</dt>
              <dd>{planLabel(company.plan, locale)}</dd>
              <dt>{d.paidUntil}</dt>
              <dd>{company.paidUntil ? fmtDate(company.paidUntil, locale) : d.noLimit}</dd>
              <dt>{d.statusLabel}</dt>
              <dd>{statusLabel}</dd>
            </dl>
            {!company.paidUntil ? (
              <p className="small muted" style={{ marginTop: 12 }}>{d.unrestrictedNote}</p>
            ) : null}
            {company.billingNote ? (
              <p className="small muted" style={{ marginTop: 8 }}>{company.billingNote}</p>
            ) : null}
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 10px" }}>
              <h2>{d.paymentContactsTitle}</h2>
            </div>
            <p className="small muted">{d.paymentContactsText}</p>
            {contacts ? (
              <div className="notice" style={{ marginTop: 12, display: "block" }}>
                <div className="small muted" style={{ marginBottom: 4 }}>{d.contactsLabel}</div>
                <div style={{ whiteSpace: "pre-wrap", fontWeight: 600 }}>{contacts}</div>
              </div>
            ) : (
              <div style={{ marginTop: 12 }}>
                <Notice>{d.paymentContactsMissing}</Notice>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="section-title" style={{ margin: "0 0 6px" }}>
              <h2>{d.readonlyRulesTitle}</h2>
            </div>
            <p className="small">{d.readonlyAllowed}</p>
            <p className="small muted">{d.readonlyForbidden}</p>
          </section>

          {admin ? (
            <>
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>{d.adminTitle}</h2>
                  <p>{d.adminLead}</p>
                </div>
              </div>
              <div className="card-body">
                <form action={extendCompanyPlanAction} className="form">
                  <input type="hidden" name="operationId" value={randomUUID()} />
                  <input
                    type="hidden"
                    name="back"
                    value={`/tariff?company=${encodeURIComponent(selectedCompanyId)}`}
                  />
                  <div className="field">
                    <label>{d.companyLabel}</label>
                    <select className="select" name="companyId" defaultValue={selectedCompanyId} required>
                      {allCompanies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} — {planLabel(c.plan, locale)} — {c.paidUntil ? fmtDate(c.paidUntil, locale) : d.noLimit}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-row">
                    <div className="field">
                      <label>{d.planLabel}</label>
                      <select className="select" name="plan" defaultValue={company.plan} required>
                        {PLANS.map((p) => (
                          <option key={p} value={p}>{planLabel(p, locale)}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>{d.monthsLabel}</label>
                      <input
                        className="input"
                        name="months"
                        type="number"
                        min={1}
                        max={120}
                        step={1}
                        defaultValue={1}
                        required
                      />
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="field">
                      <label>{d.amountLabel}</label>
                      <input
                        className="input"
                        name="amount"
                        type="text"
                        inputMode="numeric"
                        placeholder="150000"
                        required
                      />
                    </div>
                    <div className="field">
                      <label>{d.methodInputLabel}</label>
                      <select className="select" name="method" defaultValue="transfer" required>
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>{methodLabel(m, locale)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label>{d.noteLabel}</label>
                    <input className="input" name="note" type="text" maxLength={500} />
                  </div>
                  <div>
                    <button className="btn btn-primary" type="submit">{d.submitExtend}</button>
                  </div>
                </form>
              </div>
            </section>

            {revealedCode ? (
              <section className="card card-pad">
                <div className="section-title" style={{ margin: "0 0 10px" }}>
                  <h2>{d.linksTitle}</h2>
                </div>
                <p className="small">{d.linkCreatedTitle}</p>
                <div className="notice" style={{ margin: "10px 0 12px", wordBreak: "break-all" }}>
                  <code>{`/activate/${revealedCode}`}</code>
                </div>
                <CopyLinkButton
                  path={`/activate/${revealedCode}`}
                  label={d.linkCopy}
                  copiedLabel={d.linkCopied}
                />
              </section>
            ) : null}

            <section className="card">
              <div className="card-head">
                <div>
                  <h2>{d.linksTitle}</h2>
                  <p>{d.linksLead}</p>
                </div>
              </div>
              <div className="card-body">
                <form action={createPlanLinkAction} className="form">
                  <div className="form-row">
                    <div className="field">
                      <label>{d.linkPlanLabel}</label>
                      <select className="select" name="plan" defaultValue="start" required>
                        {LINK_PLANS.map((p) => (
                          <option key={p} value={p}>{planLabel(p, locale)}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>{d.linkMonthsLabel}</label>
                      <input
                        className="input"
                        name="months"
                        type="number"
                        min={1}
                        max={120}
                        step={1}
                        defaultValue={1}
                        required
                      />
                    </div>
                  </div>
                  <div className="form-row">
                    <div className="field">
                      <label>{d.linkAmountLabel}</label>
                      <input
                        className="input"
                        name="amount"
                        type="text"
                        inputMode="numeric"
                        placeholder="150000"
                        required
                      />
                    </div>
                    <div className="field">
                      <label>{d.linkCompanyLabel}</label>
                      <select className="select" name="companyId" defaultValue="">
                        <option value="">{d.linkAnyCompany}</option>
                        {allCompanies.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="field">
                    <label>{d.linkNoteLabel}</label>
                    <input className="input" name="note" type="text" maxLength={500} />
                  </div>
                  <p className="small muted">{d.linkLifetimeHint} ({PLAN_LINK_TTL_DAYS})</p>
                  <div>
                    <button className="btn btn-primary" type="submit">{d.linkSubmit}</button>
                  </div>
                </form>
              </div>
            </section>

            <section className="card">
              <div className="card-head">
                <div>
                  <h2>{d.linksTitle}</h2>
                </div>
              </div>
              {links.length === 0 ? (
                <Empty title={d.linksEmpty} icon="link" />
              ) : (
                <div className="table-wrap cards-mobile">
                  <table className="table-cards">
                    <thead>
                      <tr>
                        <th>{d.linksColPlan}</th>
                        <th className="right">{d.linksColMonths}</th>
                        <th className="right">{d.linksColAmount}</th>
                        <th>{d.linksColCompany}</th>
                        <th>{d.linksColStatus}</th>
                        <th>{d.linksColExpires}</th>
                        <th>{d.linksColCreated}</th>
                        <th>{d.linksColActions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {links.map((link) => (
                        <tr key={link.id}>
                          <td data-label={d.linksColPlan}>{planLabel(link.plan, locale)}</td>
                          <td data-label={d.linksColMonths} className="right num">{link.months}</td>
                          <td data-label={d.linksColAmount} className="right num">{fmtMoney(link.amount, locale)}</td>
                          <td data-label={d.linksColCompany}>
                            {link.companyName ?? link.usedByCompanyName ?? d.linkAnyCompany}
                          </td>
                          <td data-label={d.linksColStatus}>
                            <Badge tone={statusTone(link.status)}>{statusText(link.status)}</Badge>
                          </td>
                          <td data-label={d.linksColExpires} className="nowrap">{fmtDate(link.expiresAt, locale)}</td>
                          <td data-label={d.linksColCreated} className="nowrap">{fmtDateTime(link.createdAt, locale)}</td>
                          <td data-label={d.linksColActions}>
                            {link.status === "pending" ? (
                              <RevokeLinkButton
                                linkId={link.id}
                                title={d.linkRevokeTitle}
                                description={d.linkRevokeDescription}
                                confirmLabel={d.linkRevoke}
                                cancelLabel={d.linkCancel}
                              />
                            ) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            </>
          ) : null}
        </div>

        <div className="grid">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.historyTitle}</h2>
                <p>{d.historyLead}</p>
              </div>
            </div>
            {payments.length === 0 ? (
              <Empty title={d.historyEmpty} icon="calendar" />
            ) : (
              <div className="table-wrap cards-mobile">
                <table className="table-cards">
                  <thead>
                    <tr>
                      <th>{d.colDate}</th>
                      <th>{d.colPlan}</th>
                      <th className="right">{d.colMonths}</th>
                      <th className="right">{d.colAmount}</th>
                      <th>{d.colMethod}</th>
                      <th>{d.colNote}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td data-label={d.colDate} className="nowrap">{fmtDateTime(p.createdAt, locale)}</td>
                        <td data-label={d.colPlan}>{planLabel(p.plan, locale)}</td>
                        <td data-label={d.colMonths} className="right num">{p.months}</td>
                        <td data-label={d.colAmount} className="right num">{fmtMoney(p.amount, locale)}</td>
                        <td data-label={d.colMethod}>{methodLabel(p.method, locale)}</td>
                        <td data-label={d.colNote}>{p.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
