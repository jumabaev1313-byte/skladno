import { randomUUID } from "node:crypto";
import { unstable_noStore as noStore } from "next/cache";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { InventoryForm, type InventoryRow } from "@/components/inventory-form";
import { Empty, Notice, PageHead, StatusBadge } from "@/components/ui";
import { fmtDateTime, pluralWord } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";

export default async function InventoryPage({ searchParams }: { searchParams: SP }) {
  noStore();
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].inventory;
  const c = dict[locale].common;
  const operationId = randomUUID();
  const [products, sessions] = await Promise.all([
    prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      include: { stock: true },
      orderBy: { name: "asc" },
    }),
    prisma.inventorySession.findMany({
      where: { companyId: u.companyId },
      include: {
        user: { select: { name: true } },
        items: { include: { product: { select: { name: true, unit: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  const rows: InventoryRow[] = products.map((p) => ({
    productId: p.id,
    name: p.name,
    code: p.code,
    unit: p.unit,
    systemQty: p.stock?.quantity ?? 0,
  }));
  const canEdit = u.role === "owner";
  const startedAt = new Date().toISOString();

  return (
    <>
      <PageHead title={d.title} subtitle={d.subtitle} />
      <Flash sp={searchParams} locale={locale} />

      {canEdit && rows.length > 0 ? (
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="card-head">
            <div>
              <h2>{d.countTitle}</h2>
              <p>{pluralWord(rows.length, c.words.products, locale)}. {d.countLead}</p>
            </div>
          </div>
          <div className="card-body">
            <InventoryForm rows={rows} operationId={operationId} startedAt={startedAt} locale={locale} />
          </div>
        </section>
      ) : (
        <Notice icon="alert">
          {canEdit ? d.noProducts : d.ownerOnly}
        </Notice>
      )}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>{d.historyTitle}</h2>
            <p>{d.historyLead}</p>
          </div>
        </div>
        {sessions.length === 0 ? (
          <Empty title={d.emptyTitle} text={d.emptyText} icon="layers" />
        ) : (
          <div className="card-body">
            {sessions.map((s) => {
              const changed = s.items.filter((i) => i.difference !== 0).length;
              return (
                <details className="panel" key={s.id} style={{ marginBottom: 10 }}>
                  <summary>
                    <Icon name="layers" size={16} /> <span className="chev">▶</span>
                    <span style={{ flex: 1 }}>{fmtDateTime(s.createdAt, locale)} · {s.user.name}</span>
                    <StatusBadge tone={changed ? "warn" : "success"} label={changed ? `${d.differences} ${changed}` : d.noDifferences} icon={changed ? "alert" : "check"} />
                  </summary>
                  <div className="panel-body">
                    {s.note ? <p className="small muted">{s.note}</p> : null}
                    <div className="table-wrap">
                      <table className="compact">
                        <thead>
                          <tr>
                            <th>{d.thProduct}</th>
                            <th className="right">{d.thWas}</th>
                            <th className="right">{d.thNow}</th>
                            <th className="right">{d.thDiff}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.items.map((i) => (
                            <tr key={i.id}>
                              <td className="strong">{i.product.name}</td>
                              <td className="right num muted">{i.systemQty} {i.product.unit}</td>
                              <td className="right num">{i.actualQty} {i.product.unit}</td>
                              <td className={`right num strong ${i.difference > 0 ? "qty-in" : i.difference < 0 ? "qty-out" : "muted"}`}>
                                {i.difference > 0 ? `+${i.difference}` : i.difference}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
