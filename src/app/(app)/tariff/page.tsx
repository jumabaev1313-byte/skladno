import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { getLocale } from "@/lib/locale";
import { dict } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { Flash, type SP } from "@/components/flash";
import { Badge, Empty, Notice, PageHead } from "@/components/ui";
import {
  BILLING_CONTACTS_ENV,
  isMissingBillingColumnError,
  listVisiblePlanPayments,
  methodLabel,
  planLabel,
  tariffState,
} from "@/lib/billing";

export const dynamic = "force-dynamic";

export default async function TariffPage({ searchParams }: { searchParams: SP }) {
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
