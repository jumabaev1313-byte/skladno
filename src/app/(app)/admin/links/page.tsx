import { requirePlatformAdmin } from "@/lib/admin-guard";
import { formatAdminDateTime, formatExpenseDate } from "@/lib/admin-metrics";
import { listCompaniesForBillingAdmin, planLabel } from "@/lib/billing";
import { LINK_PLANS, listPlanLinksForAdmin, PLAN_LINK_TTL_DAYS, type PlanLinkStatus } from "@/lib/plan-links";
import { dict } from "@/lib/i18n";
import { fmtMoney } from "@/lib/format";
import { type SP } from "@/components/flash";
import { Badge, Empty, PageHead } from "@/components/ui";
import { CreatePlanLinkForm } from "@/components/create-plan-link-form";
import { RevokeLinkButton } from "@/components/revoke-link-button";

export const dynamic = "force-dynamic";

const statusText = (s: PlanLinkStatus) =>
  s === "pending" ? "Активна"
    : s === "used" ? "Использована"
      : s === "expired" ? "Истекла"
        : "Отозвана";

const statusTone = (s: PlanLinkStatus): "success" | "neutral" | "warn" | "danger" =>
  s === "pending" ? "success" : s === "used" ? "neutral" : s === "expired" ? "warn" : "danger";

export default async function AdminLinksPage({ searchParams }: { searchParams: SP }) {
  const u = await requirePlatformAdmin();
  void searchParams;
  const d = dict.ru.billing;
  const [companies, links] = await Promise.all([
    listCompaniesForBillingAdmin(u.id),
    listPlanLinksForAdmin(u.id),
  ]);

  return (
    <>
      <PageHead
        title="Ссылки активации"
        subtitle="Одноразовые ссылки на активацию тарифа. Код показывается один раз при создании и в базе хранится только его хэш."
      />

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>Создать ссылку активации</h2>
            <p>Ссылка действует {PLAN_LINK_TTL_DAYS} дней и может быть отозвана до использования.</p>
          </div>
        </div>
        <div className="card-body">
          <CreatePlanLinkForm
            plans={[...LINK_PLANS]}
            companies={companies.map((c) => ({ id: c.id, name: c.name }))}
            labels={{
              plan: d.linkPlanLabel,
              months: d.linkMonthsLabel,
              amount: d.linkAmountLabel,
              company: d.linkCompanyLabel,
              anyCompany: d.linkAnyCompany,
              note: d.linkNoteLabel,
              submit: d.linkSubmit,
              pending: d.linkSubmitting,
              createdTitle: d.linkCreatedTitle,
              copy: d.linkCopy,
              copied: d.linkCopied,
              lifetime: `${d.linkLifetimeHint} (${PLAN_LINK_TTL_DAYS})`,
            }}
          />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Список ссылок</h2>
            <p>Коды ссылок не отображаются; доступны только тариф, срок, статус и действие.</p>
          </div>
        </div>
        {links.length === 0 ? (
          <Empty title="Ссылок пока нет" icon="link" />
        ) : (
          <div className="table-wrap cards-mobile">
            <table className="table-cards compact">
              <thead>
                <tr>
                  <th>Тариф</th>
                  <th className="right">Мес.</th>
                  <th className="right">Сумма</th>
                  <th>Компания</th>
                  <th>Статус</th>
                  <th>Действует до</th>
                  <th>Создана</th>
                  <th>Действие</th>
                </tr>
              </thead>
              <tbody>
                {links.map((link) => (
                  <tr key={link.id}>
                    <td data-label="Тариф">{planLabel(link.plan, "ru")}</td>
                    <td data-label="Мес." className="right num">{link.months}</td>
                    <td data-label="Сумма" className="right num">{fmtMoney(link.amount)}</td>
                    <td data-label="Компания">
                      {link.companyName ?? link.usedByCompanyName ?? "Любая компания"}
                    </td>
                    <td data-label="Статус"><Badge tone={statusTone(link.status)}>{statusText(link.status)}</Badge></td>
                    <td data-label="Действует до" className="nowrap">{formatExpenseDate(link.expiresAt)}</td>
                    <td data-label="Создана" className="nowrap">{formatAdminDateTime(link.createdAt)}</td>
                    <td data-label="Действие">
                      {link.status === "pending" ? (
                        <RevokeLinkButton
                          linkId={link.id}
                          title={d.linkRevokeTitle}
                          description={d.linkRevokeDescription}
                          confirmLabel="Отозвать"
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
  );
}
