import { requirePlatformAdmin } from "@/lib/admin-guard";
import { formatMonthLabel, getAdminOverview } from "@/lib/admin-metrics";
import { planLabel } from "@/lib/billing";
import { fmtMoney } from "@/lib/format";
import { dict, tpl } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { type SP } from "@/components/flash";
import { Empty, PageHead, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage({ searchParams }: { searchParams: SP }) {
  await requirePlatformAdmin();
  void searchParams;
  const locale = await getLocale();
  const d = dict[locale].admin;
  const o = await getAdminOverview();

  return (
    <>
      <PageHead title={d.overviewTitle} subtitle={d.overviewSubtitle} />

      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="four-col">
          <Stat
            label={d.statRevenueCurrent}
            value={fmtMoney(o.revenueCurrent, locale)}
            hint={tpl(d.statPrevMonth, { value: fmtMoney(o.revenuePrev, locale) })}
            icon="chart"
          />
          <Stat
            label={d.statSalesCurrent}
            value={o.salesCurrent}
            hint={tpl(d.statPrevMonth, { value: o.salesPrev })}
            icon="tag"
          />
          <Stat
            label={d.statMrr}
            value={fmtMoney(o.mrr, locale)}
            hint={d.statMrrHint}
            icon="calendar"
          />
          <Stat
            label={d.statConversion}
            value={`${o.conversionTrialToPaid}%`}
            hint={tpl(d.statNewRegistrations30d, { value: o.newRegistrations30d })}
          />
        </div>
      </div>

      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="four-col">
          <Stat label={d.statCompaniesTotal} value={o.companiesTotal} icon="building" />
          <Stat label={d.statCompaniesTrial} value={o.companiesTrial} />
          <Stat label={d.statCompaniesPaidActive} value={o.companiesPaidActive} tone="ok" />
          <Stat label={d.statCompaniesExpiring7d} value={o.companiesExpiring7d} tone="warn" icon="clock" />
          <Stat label={d.statCompaniesExpired} value={o.companiesExpired} tone="warn" icon="alert" />
        </div>
      </div>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{d.salesByPlanTitle}</h2>
              <p>{d.salesByPlanLead}</p>
            </div>
          </div>
          {o.salesByPlan.length === 0 ? (
            <Empty title={d.salesByPlanEmpty} icon="tag" />
          ) : (
            <div className="table-wrap cards-mobile">
              <table className="table-cards compact">
                <thead>
                  <tr>
                    <th>{d.colPlan}</th>
                    <th className="right">{d.colSales}</th>
                    <th className="right">{d.colAmount}</th>
                  </tr>
                </thead>
                <tbody>
                  {o.salesByPlan.map((r) => (
                    <tr key={r.plan}>
                      <td data-label={d.colPlan}>{planLabel(r.plan, locale)}</td>
                      <td data-label={d.colSales} className="right num">{r.count}</td>
                      <td data-label={d.colAmount} className="right num">{fmtMoney(r.revenue, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>{d.revenueByMonthTitle}</h2>
              <p>{d.revenueByMonthLead}</p>
            </div>
          </div>
          <div className="table-wrap cards-mobile">
            <table className="table-cards compact">
              <thead>
                <tr>
                  <th>{d.colMonth}</th>
                  <th className="right">{d.colSales}</th>
                  <th className="right">{d.colRevenue}</th>
                </tr>
              </thead>
              <tbody>
                {o.revenueByMonth.map((r) => (
                  <tr key={r.month}>
                    <td data-label={d.colMonth} className="nowrap">{formatMonthLabel(r.month, locale)}</td>
                    <td data-label={d.colSales} className="right num">{r.count}</td>
                    <td data-label={d.colRevenue} className="right num">{fmtMoney(r.revenue, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
