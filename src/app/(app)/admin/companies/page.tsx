import { randomUUID } from "node:crypto";
import { requirePlatformAdmin } from "@/lib/admin-guard";
import { formatAdminDateTime, formatExpenseDate, getAdminCompanies } from "@/lib/admin-metrics";
import { methodLabel, PAYMENT_METHODS, planLabel, PLANS, type TariffState } from "@/lib/billing";
import { extendCompanyPlanAction } from "@/app/actions";
import { type SP } from "@/components/flash";
import { Badge, Empty, PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

function statusInfo(s: TariffState): { label: string; tone: "success" | "warn" | "danger" } {
  if (s === "expired") return { label: "Срок истёк", tone: "danger" };
  if (s === "expiring") return { label: "Истекает в течение 7 дней", tone: "warn" };
  return { label: "Активен", tone: "success" };
}

export default async function AdminCompaniesPage({ searchParams }: { searchParams: SP }) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  const rows = await getAdminCompanies();
  const requested = typeof sp.company === "string" ? sp.company : "";
  const selectedCompanyId = rows.find((r) => r.id === requested)?.id ?? rows[0]?.id ?? "";

  return (
    <>
      <PageHead
        title="Компании"
        subtitle="Биллинг-сводка по компаниям. Состав товаров, движений, клиентов и заказов здесь не отображается."
      />

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>Продлить тариф вручную</h2>
            <p>Добавляет запись в журнал оплат и продлевает срок. Повторная отправка с тем же ключом не создаёт дубликат.</p>
          </div>
        </div>
        <div className="card-body">
          {rows.length === 0 ? (
            <Empty title="Компаний пока нет" icon="building" />
          ) : (
            <form action={extendCompanyPlanAction} className="form" id="extend">
              <input type="hidden" name="operationId" value={randomUUID()} />
              <input type="hidden" name="back" value={`/admin/companies?company=${encodeURIComponent(selectedCompanyId)}`} />
              <div className="field">
                <label htmlFor="companyId">Компания</label>
                <select className="select" id="companyId" name="companyId" defaultValue={selectedCompanyId} required>
                  {rows.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {planLabel(c.plan, "ru")} — {c.paidUntil ? formatExpenseDate(c.paidUntil) : "Без ограничений"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="plan">Тариф</label>
                  <select className="select" id="plan" name="plan" defaultValue="business" required>
                    {PLANS.map((p) => (
                      <option key={p} value={p}>{planLabel(p, "ru")}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="months">Срок, месяцев</label>
                  <input className="input" id="months" name="months" type="number" min={1} max={120} step={1} defaultValue={1} required />
                </div>
              </div>
              <div className="form-row">
                <div className="field">
                  <label htmlFor="amount">Сумма, сум</label>
                  <input className="input" id="amount" name="amount" type="text" inputMode="numeric" placeholder="150000" required />
                </div>
                <div className="field">
                  <label htmlFor="method">Способ оплаты</label>
                  <select className="select" id="method" name="method" defaultValue="transfer" required>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>{methodLabel(m, "ru")}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="note">Примечание (необязательно)</label>
                <input className="input" id="note" name="note" type="text" maxLength={500} />
              </div>
              <div>
                <button className="btn btn-primary" type="submit">Продлить вручную</button>
              </div>
            </form>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Список компаний</h2>
            <p>Движения — только количество за последние 30 дней, без деталей. Дата регистрации доступна для компаний, активированных по ссылке (в схеме нет даты создания компании).</p>
          </div>
        </div>
        {rows.length === 0 ? (
          <Empty title="Компаний пока нет" icon="building" />
        ) : (
          <div className="table-wrap cards-mobile">
            <table className="table-cards compact">
              <thead>
                <tr>
                  <th>Название</th>
                  <th>Тариф</th>
                  <th>Оплачено до</th>
                  <th>Статус</th>
                  <th>Регистрация</th>
                  <th className="right">Движений за 30 дней</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const st = statusInfo(c.status);
                  return (
                    <tr key={c.id}>
                      <td data-label="Название">{c.name}</td>
                      <td data-label="Тариф">{planLabel(c.plan, "ru")}</td>
                      <td data-label="Оплачено до" className="nowrap">
                        {c.paidUntil ? formatExpenseDate(c.paidUntil) : "Без ограничений"}
                      </td>
                      <td data-label="Статус"><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td data-label="Регистрация" className="nowrap">
                        {c.registeredAt ? formatAdminDateTime(c.registeredAt) : "—"}
                      </td>
                      <td data-label="Движений за 30 дней" className="right num">{c.movements30d}</td>
                      <td data-label="Действие">
                        <a className="btn btn-sm" href={`?company=${encodeURIComponent(c.id)}#extend`}>
                          Продлить вручную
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
