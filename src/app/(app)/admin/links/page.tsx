import { requirePlatformAdmin } from "@/lib/admin-guard";
import { formatAdminDateTime, formatExpenseDate } from "@/lib/admin-metrics";
import { listCompaniesForBillingAdmin, planLabel } from "@/lib/billing";
import { LINK_PLANS, listPlanLinksForAdmin, PLAN_LINK_TTL_DAYS, type PlanLinkStatus } from "@/lib/plan-links";
import { dict, tpl } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { fmtMoney } from "@/lib/format";
import { type SP } from "@/components/flash";
import { Badge, Empty, PageHead } from "@/components/ui";
import { CreatePlanLinkForm } from "@/components/create-plan-link-form";
import { RevokeLinkButton } from "@/components/revoke-link-button";

export const dynamic = "force-dynamic";

const statusTone = (s: PlanLinkStatus): "success" | "neutral" | "warn" | "danger" =>
  s === "pending" ? "success" : s === "used" ? "neutral" : s === "expired" ? "warn" : "danger";

export default async function AdminLinksPage({ searchParams }: { searchParams: SP }) {
  const u = await requirePlatformAdmin();
  void searchParams;
  const locale = await getLocale();
  const d = dict[locale].admin;
  const db = dict[locale].billing;
  const statusText = (s: PlanLinkStatus) =>
    s === "pending" ? d.linkStatusPending
      : s === "used" ? d.linkStatusUsed
        : s === "expired" ? d.linkStatusExpired
          : d.linkStatusRevoked;
  const [companies, links] = await Promise.all([
    listCompaniesForBillingAdmin(u.id),
    listPlanLinksForAdmin(u.id),
  ]);

  return (
    <>
      <PageHead title={d.linksTitle} subtitle={d.linksSubtitle} />

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <div>
            <h2>{d.createLinkTitle}</h2>
            <p>{tpl(d.createLinkLead, { days: PLAN_LINK_TTL_DAYS })}</p>
          </div>
        </div>
        <div className="card-body">
          <CreatePlanLinkForm
            plans={[...LINK_PLANS]}
            companies={companies.map((c) => ({ id: c.id, name: c.name }))}
            labels={{
              plan: db.linkPlanLabel,
              months: db.linkMonthsLabel,
              amount: db.linkAmountLabel,
              company: db.linkCompanyLabel,
              anyCompany: db.linkAnyCompany,
              note: db.linkNoteLabel,
              submit: db.linkSubmit,
              pending: db.linkSubmitting,
              createdTitle: db.linkCreatedTitle,
              copy: db.linkCopy,
              copied: db.linkCopied,
              lifetime: `${db.linkLifetimeHint} (${PLAN_LINK_TTL_DAYS})`,
              planNames: Object.fromEntries(LINK_PLANS.map((p) => [p, planLabel(p, locale)])),
            }}
          />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>{d.linkListTitle}</h2>
            <p>{d.linkListLead}</p>
          </div>
        </div>
        {links.length === 0 ? (
          <Empty title={d.linksEmpty} icon="link" />
        ) : (
          <div className="table-wrap cards-mobile">
            <table className="table-cards compact">
              <thead>
                <tr>
                  <th>{d.colPlan}</th>
                  <th className="right">{d.colMonths}</th>
                  <th className="right">{d.colAmount}</th>
                  <th>{d.colCompany}</th>
                  <th>{d.thStatus}</th>
                  <th>{d.colValidUntil}</th>
                  <th>{d.colCreated}</th>
                  <th>{d.colActions}</th>
                </tr>
              </thead>
              <tbody>
                {links.map((link) => (
                  <tr key={link.id}>
                    <td data-label={d.colPlan}>{planLabel(link.plan, locale)}</td>
                    <td data-label={d.colMonths} className="right num">{link.months}</td>
                    <td data-label={d.colAmount} className="right num">{fmtMoney(link.amount, locale)}</td>
                    <td data-label={d.colCompany}>
                      {link.companyName ?? link.usedByCompanyName ?? d.anyCompany}
                    </td>
                    <td data-label={d.thStatus}><Badge tone={statusTone(link.status)}>{statusText(link.status)}</Badge></td>
                    <td data-label={d.colValidUntil} className="nowrap">{formatExpenseDate(link.expiresAt)}</td>
                    <td data-label={d.colCreated} className="nowrap">{formatAdminDateTime(link.createdAt)}</td>
                    <td data-label={d.colActions}>
                      {link.status === "pending" ? (
                        <RevokeLinkButton
                          linkId={link.id}
                          title={db.linkRevokeTitle}
                          description={db.linkRevokeDescription}
                          confirmLabel={d.revokeConfirmLabel}
                          cancelLabel={db.linkCancel}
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
