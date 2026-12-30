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
import { type SP } from "@/components/flash";
import { Empty, Notice, PageHead, Stat } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminFinancePage({ searchParams }: { searchParams: SP }) {
  await requirePlatformAdmin();
  void searchParams;
  const [summary, expenses] = await Promise.all([getFinanceSummary(), listExpenses()]);
  const cur = summary.current;

  return (
    <>
      <PageHead
        title="Финансы"
        subtitle="Доходы от тарифов, расходы платформы и прибыль по месяцам (Asia/Tashkent)."
      />

      {!summary.expensesAvailable ? (
        <div style={{ marginBottom: 16 }}>
          <Notice tone="warn" icon="alert">
            Таблица расходов ещё не создана. Примените SQL-миграцию вручную, затем добавьте расходы.
          </Notice>
        </div>
      ) : null}

      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="three-col">
          <Stat label={`Выручка — ${formatMonthLabel(cur.month)}`} value={fmtMoney(cur.revenue)} icon="chart" />
          <Stat
            label={`Расходы — ${formatMonthLabel(cur.month)}`}
            value={summary.expensesAvailable ? fmtMoney(cur.expenses) : "—"}
            hint={summary.expensesAvailable ? `Записей: ${cur.expenseCount}` : "Таблица расходов ещё не создана"}
          />
          <Stat
            label={`Прибыль — ${formatMonthLabel(cur.month)}`}
            value={summary.expensesAvailable ? fmtMoney(cur.profit) : "—"}
            tone={cur.profit >= 0 ? "ok" : "warn"}
          />
        </div>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>Доходы, расходы и прибыль по месяцам</h2>
            <p>Последние 12 месяцев. Выручка — подтверждённые платежи по тарифам без аккаунта платформы.</p>
          </div>
        </div>
        <div className="table-wrap cards-mobile">
          <table className="table-cards compact">
            <thead>
              <tr>
                <th>Месяц</th>
                <th className="right">Продаж</th>
                <th className="right">Доход</th>
                <th className="right">Расход</th>
                <th className="right">Прибыль</th>
              </tr>
            </thead>
            <tbody>
              {summary.months.map((m) => (
                <tr key={m.month}>
                  <td data-label="Месяц" className="nowrap">{formatMonthLabel(m.month)}</td>
                  <td data-label="Продаж" className="right num">{m.salesCount}</td>
                  <td data-label="Доход" className="right num">{fmtMoney(m.revenue)}</td>
                  <td data-label="Расход" className="right num">
                    {summary.expensesAvailable ? fmtMoney(m.expenses) : "—"}
                  </td>
                  <td data-label="Прибыль" className="right num">
                    {summary.expensesAvailable ? fmtMoney(m.profit) : "—"}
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
                <h2>Добавить расход</h2>
                <p>Журнал только пополняется: записи нельзя изменить или удалить. Ошибку исправляют новой записью с отрицательной суммой.</p>
              </div>
            </div>
            <div className="card-body">
              <form action={createExpenseAction} className="form">
                <input type="hidden" name="back" value="/admin/finance" />
                <div className="form-row">
                  <div className="field">
                    <label htmlFor="date">Дата</label>
                    <input className="input" id="date" name="date" type="date" required />
                  </div>
                  <div className="field">
                    <label htmlFor="category">Категория</label>
                    <select className="select" id="category" name="category" required>
                      {EXPENSE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>{EXPENSE_CATEGORY_LABELS[c]}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="amount">Сумма, сум (отрицательная — корректировка)</label>
                  <input className="input" id="amount" name="amount" type="text" inputMode="numeric" placeholder="500000" required />
                </div>
                <div className="field">
                  <label htmlFor="note">Примечание (необязательно)</label>
                  <input className="input" id="note" name="note" type="text" maxLength={500} />
                </div>
                <div>
                  <button className="btn btn-primary" type="submit">Записать расход</button>
                </div>
              </form>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <h2>Журнал расходов</h2>
                <p>Только добавление; редактирование и удаление запрещены.</p>
              </div>
            </div>
            {expenses.length === 0 ? (
              <Empty title="Расходов пока нет" icon="calendar" />
            ) : (
              <div className="table-wrap cards-mobile">
                <table className="table-cards compact">
                  <thead>
                    <tr>
                      <th>Дата</th>
                      <th>Категория</th>
                      <th className="right">Сумма</th>
                      <th>Примечание</th>
                      <th>Записано</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.map((e) => (
                      <tr key={e.id}>
                        <td data-label="Дата" className="nowrap">{formatExpenseDate(e.date)}</td>
                        <td data-label="Категория">{expenseCategoryLabel(e.category)}</td>
                        <td data-label="Сумма" className="right num">{fmtMoney(e.amount)}</td>
                        <td data-label="Примечание">{e.note || "—"}</td>
                        <td data-label="Записано" className="nowrap">{formatAdminDateTime(e.createdAt)}</td>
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
