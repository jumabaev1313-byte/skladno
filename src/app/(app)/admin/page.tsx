import { requirePlatformAdmin } from "@/lib/admin-guard";
import { formatMonthLabel, getAdminOverview } from "@/lib/admin-metrics";
import { planLabel } from "@/lib/billing";
import { fmtMoney } from "@/lib/format";
import { type SP } from "@/components/flash";
import { Empty, PageHead, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage({ searchParams }: { searchParams: SP }) {
  await requirePlatformAdmin();
  void searchParams;
  const o = await getAdminOverview();

  return (
    <>
      <PageHead
        title="Админ-панель"
        subtitle="Сводка по выручке и компаниям платформы. Границы месяцев — Asia/Tashkent. Аккаунт владельца платформы исключён."
      />

      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="four-col">
          <Stat
            label="Выручка за текущий месяц"
            value={fmtMoney(o.revenueCurrent)}
            hint={`Предыдущий месяц: ${fmtMoney(o.revenuePrev)}`}
            icon="chart"
          />
          <Stat
            label="Продаж за текущий месяц"
            value={o.salesCurrent}
            hint={`Предыдущий месяц: ${o.salesPrev}`}
            icon="tag"
          />
          <Stat
            label="MRR (оценка)"
            value={fmtMoney(o.mrr)}
            hint="Сумма последних оплат активных тарифов, приведённая к 1 месяцу"
            icon="calendar"
          />
          <Stat
            label="Конверсия trial → оплаченный"
            value={`${o.conversionTrialToPaid}%`}
            hint={`Новых регистраций за 30 дней: ${o.newRegistrations30d}`}
          />
        </div>
      </div>

      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="four-col">
          <Stat label="Всего компаний" value={o.companiesTotal} icon="building" />
          <Stat label="На пробном тарифе" value={o.companiesTrial} />
          <Stat label="Оплаченные активные" value={o.companiesPaidActive} tone="ok" />
          <Stat label="Истекают в течение 7 дней" value={o.companiesExpiring7d} tone="warn" icon="clock" />
          <Stat label="Срок истёк" value={o.companiesExpired} tone="warn" icon="alert" />
        </div>
      </div>

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Продажи по тарифам за текущий месяц</h2>
              <p>Количество оплат и сумма по тарифному плану.</p>
            </div>
          </div>
          {o.salesByPlan.length === 0 ? (
            <Empty title="Продаж за этот месяц пока нет" icon="tag" />
          ) : (
            <div className="table-wrap cards-mobile">
              <table className="table-cards compact">
                <thead>
                  <tr>
                    <th>Тариф</th>
                    <th className="right">Продаж</th>
                    <th className="right">Сумма</th>
                  </tr>
                </thead>
                <tbody>
                  {o.salesByPlan.map((r) => (
                    <tr key={r.plan}>
                      <td data-label="Тариф">{planLabel(r.plan, "ru")}</td>
                      <td data-label="Продаж" className="right num">{r.count}</td>
                      <td data-label="Сумма" className="right num">{fmtMoney(r.revenue)}</td>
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
              <h2>Выручка по месяцам (12 месяцев)</h2>
              <p>Учтены подтверждённые платежи по тарифам без аккаунта платформы.</p>
            </div>
          </div>
          <div className="table-wrap cards-mobile">
            <table className="table-cards compact">
              <thead>
                <tr>
                  <th>Месяц</th>
                  <th className="right">Продаж</th>
                  <th className="right">Выручка</th>
                </tr>
              </thead>
              <tbody>
                {o.revenueByMonth.map((r) => (
                  <tr key={r.month}>
                    <td data-label="Месяц" className="nowrap">{formatMonthLabel(r.month)}</td>
                    <td data-label="Продаж" className="right num">{r.count}</td>
                    <td data-label="Выручка" className="right num">{fmtMoney(r.revenue)}</td>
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
