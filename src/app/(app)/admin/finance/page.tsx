import { requirePlatformAdmin } from "@/lib/admin-guard";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  expenseCategoryLabel,
  formatAdminDateTime,
  formatExpenseDate,
  formatMonthLabel,
  getFinanceSummary,
  listExpenses,
} from "@/lib/admin-metrics";
import { createExpenseAction } from "@/app/actions";
import { fmtMoney } from "@/lib/format";
import { dict, tpl } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { type SP } from "@/components/flash";
import { Empty, Notice, PageHead, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminFinancePage({ searchParams }: { searchParams: SP }) {
  await requirePlatformAdmin();
  void searchParams;
  const locale = await getLocale();
  const d = dict[locale].admin;
  const [summary, expenses] = await Promise.all([getFinanceSummary(), listExpenses()]);
  const cur = summary.current;

  return (
    <>
      <PageHead title={d.financeTitle} subtitle={d.financeSubtitle} />

      {!summary.expensesAvailable ? (
        <div style={{ marginBottom: 16 }}>
          <Notice tone="warn" icon="alert">
            {d.expensesMissingNotice}
          </Notice>
        </div>
      ) : null}

      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="three-col">
          <Stat label={`${d.statRevenue} — ${formatMonthLabel(cur.month, locale)}`} value={fmtMoney(cur.revenue, locale)} icon="chart" />
          <Stat
            label={`${d.statExpenses} — ${formatMonthLabel(cur.month, locale)}`}
            value={summary.expensesAvailable ? fmtMoney(cur.expenses, locale) : "—"}
            hint={summary.expensesAvailable ? tpl(d.recordsCount, { value: cur.expenseCount }) : d.expensesMissingStat}
          />
          <Stat
            label={`${d.statProfit} — ${formatMonthLabel(cur.month, locale)}`}
            value={summary.expensesAvailable ? fmtMoney(cur.profit, locale) : "—"}
            tone={cur.profit >= 0 ? "ok" : "warn"}
          />
        </div>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>{d.financeByMonthTitle}</h2>
            <p>{d.financeByMonthLead}</p>
          </div>
        </div>
        <div className="table-wrap cards-mobile">
          <table className="table-cards compact">
            <thead>
              <tr>
                <th>{d.colMonth}</th>
                <th className="right">{d.colSales}</th>
                <th className="right">{d.colIncome}</th>
                <th className="right">{d.colExpense}</th>
                <th className="right">{d.colProfit}</th>
              </tr>
            </thead>
            <tbody>
              {summary.months.map((m) => (
                <tr key={m.month}>
                  <td data-label={d.colMonth} className="nowrap">{formatMonthLabel(m.month, locale)}</td>
                  <td data-label={d.colSales} className="right num">{m.salesCount}</td>
                  <td data-label={d.colIncome} className="right num">{fmtMoney(m.revenue, locale)}</td>
                  <td data-label={d.colExpense} className="right num">
                    {summary.expensesAvailable ? fmtMoney(m.expenses, locale) : "—"}
                  </td>
                  <td data-label={d.colProfit} className="right num">
                    {summary.expensesAvailable ? fmtMoney(m.profit, locale) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {summary.expensesAvailable ? (
        <>
          <section className="card" style={{ marginBottom: 16 }}>
            <div className="card-head">
              <div>
                <h2>{d.addExpenseTitle}</h2>
                <p>{d.addExpenseLead}</p>
              </div>
            </div>
            <div className="card-body">
              <form action={createExpenseAction} className="form">
                <input type="hidden" name="back" value="/admin/finance" />
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="date">{d.dateLabel}</label>
                    <input className="input" id="date" name="date" type="date" required />
                  </div>
                  <div className="field">
                    <label htmlFor="category">{d.categoryLabel}</label>
                    <select className="select" id="category" name="category" required>
                      {EXPENSE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[locale][c]}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="amount">{d.amountCorrectionLabel}</label>
                  <input className="input" id="amount" name="amount" type="text" inputMode="numeric" placeholder="500000" required />
                </div>
                <div className="field">
                  <label htmlFor="note">{d.noteLabel}</label>
                  <input className="input" id="note" name="note" type="text" maxLength={500} />
                </div>
                <div>
                  <button className="btn btn-primary" type="submit">{d.submitExpense}</button>
                </div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>{d.expenseLogTitle}</h2>
                <p>{d.expenseLogLead}</p>
              </div>
            </div>
            {expenses.length === 0 ? (
              <Empty title={d.expensesEmpty} icon="calendar" />
            ) : (
              <div className="table-wrap cards-mobile">
                <table className="table-cards compact">
                  <thead>
                    <tr>
                      <th>{d.dateLabel}</th>
                      <th>{d.colCategory}</th>
                      <th className="right">{d.colAmount}</th>
                      <th>{d.colNote}</th>
                      <th>{d.colRecorded}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.id}>
                        <td data-label={d.dateLabel} className="nowrap">{formatExpenseDate(e.date)}</td>
                        <td data-label={d.colCategory}>{expenseCategoryLabel(e.category, locale)}</td>
                        <td data-label={d.colAmount} className="right num">{fmtMoney(e.amount, locale)}</td>
                        <td data-label={d.colNote}>{e.note || "—"}</td>
                        <td data-label={d.colRecorded} className="nowrap">{formatAdminDateTime(e.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </>
  );
}
