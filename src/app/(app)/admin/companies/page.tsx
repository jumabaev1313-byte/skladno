import { randomUUID } from "node:crypto";
import { requirePlatformAdmin } from "@/lib/admin-guard";
import { formatAdminDateTime, formatExpenseDate, getAdminCompanies } from "@/lib/admin-metrics";
import { methodLabel, PAYMENT_METHODS, planLabel, PLANS, type TariffState } from "@/lib/billing";
import { extendCompanyPlanAction } from "@/app/actions";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { type SP } from "@/components/flash";
import { Badge, Empty, PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

const SELECT_PLANS = PLANS.filter((p) => p !== "pro");

export default async function AdminCompaniesPage({ searchParams }: { searchParams: SP }) {
  await requirePlatformAdmin();
  const locale = await getLocale();
  const d = dict[locale].admin;
  const sp = await searchParams;
  const rows = await getAdminCompanies();
  const requested = typeof sp.company === "string" ? sp.company : "";
  const selectedCompanyId = rows.find((r) => r.id === requested)?.id ?? rows[0]?.id ?? "";

  const statusInfo = (s: TariffState): { label: string; tone: "success" | "warn" | "danger" } => {
    if (s === "expired") return { label: d.statusExpired, tone: "danger" };
    if (s === "expiring") return { label: d.statusExpiring, tone: "warn" };
    return { label: d.statusActive, tone: "success" };
  };

  return (
    <>
      <PageHead title={d.companiesTitle} subtitle={d.companiesSubtitle} />

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>{d.extendTitle}</h2>
            <p>{d.extendLead}</p>
          </div>
        </div>
        <div className="card-body">
          {rows.length === 0 ? (
            <Empty title={d.companiesEmpty} icon="building" />
          ) : (
            <form action={extendCompanyPlanAction} className="form" id="extend">
              <input type="hidden" name="operationId" value={randomUUID()} />
              <input type="hidden" name="back" value={`/admin/companies?company=${encodeURIComponent(selectedCompanyId)}`} />
              <div className="field">
                <label htmlFor="companyId">{d.companyLabel}</label>
                <select className="select" id="companyId" name="companyId" defaultValue={selectedCompanyId} required>
                  {rows.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {planLabel(c.plan, locale)} — {c.paidUntil ? formatExpenseDate(c.paidUntil) : d.noLimit}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="plan">{d.planLabel}</label>
                  <select className="select" id="plan" name="plan" defaultValue="business" required>
                    {SELECT_PLANS.map((p) => (
                      <option key={p} value={p}>{planLabel(p, locale)}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="months">{d.monthsLabel}</label>
                  <input className="input" id="months" name="months" type="number" min={1} max={120} step={1} defaultValue={1} required />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="amount">{d.amountLabel}</label>
                  <input className="input" id="amount" name="amount" type="text" inputMode="numeric" placeholder="150000" required />
                </div>
                <div className="field">
                  <label htmlFor="method">{d.methodLabel}</label>
                  <select className="select" id="method" name="method" defaultValue="transfer" required>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>{methodLabel(m, locale)}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="note">{d.noteLabel}</label>
                <input className="input" id="note" name="note" type="text" maxLength={500} />
              </div>
              <div>
                <button className="btn btn-primary" type="submit">{d.extendSubmit}</button>
              </div>
            </form>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>{d.companiesListTitle}</h2>
            <p>{d.companiesListLead}</p>
          </div>
        </div>
        {rows.length === 0 ? (
          <Empty title={d.companiesEmpty} icon="building" />
        ) : (
          <div className="table-wrap cards-mobile">
            <table className="table-cards compact">
              <thead>
                <tr>
                  <th>{d.thName}</th>
                  <th>{d.colPlan}</th>
                  <th>{d.thPaidUntil}</th>
                  <th>{d.thStatus}</th>
                  <th>{d.thRegistered}</th>
                  <th className="right">{d.thMovements30d}</th>
                  <th>{d.thAction}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const st = statusInfo(c.status);
                  return (
                    <tr key={c.id}>
                      <td data-label={d.thName}>{c.name}</td>
                      <td data-label={d.colPlan}>{planLabel(c.plan, locale)}</td>
                      <td data-label={d.thPaidUntil} className="nowrap">
                        {c.paidUntil ? formatExpenseDate(c.paidUntil) : d.noLimit}
                      </td>
                      <td data-label={d.thStatus}><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td data-label={d.thRegistered} className="nowrap">
                        {c.registeredAt ? formatAdminDateTime(c.registeredAt) : "—"}
                      </td>
                      <td data-label={d.thMovements30d} className="right num">{c.movements30d}</td>
                      <td data-label={d.thAction}>
                        <a className="btn btn-sm" href={`?company=${encodeURIComponent(c.id)}#extend`}>
                          {d.extendSubmit}
                        </a>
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
