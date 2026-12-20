import { randomUUID } from "node:crypto";
import { unstable_noStore as noStore } from "next/cache";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { InventoryForm, type InventoryRow } from "@/components/inventory-form";
import { Badge, Empty, Notice, PageHead } from "@/components/ui";
import { fmtDateTime, productsWord } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function InventoryPage({ searchParams }: { searchParams: SP }) {
  noStore();
  const u = await need();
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
      <PageHead
        title="Инвентаризация / Inventarizatsiya"
        subtitle="Пересчёт по факту. Разницу считает сервер от текущего остатка. / Fakt qoldig'i, farq serverda hisoblanadi."
      />
      <Flash sp={searchParams} />

      {canEdit && rows.length > 0 ? (
        <section className="card" style={{ marginBottom: 16 }}>
          <div className="card-head">
            <div>
              <h2>Пересчёт товаров / Tovarlarni sanash</h2>
              <p>{productsWord(rows.length)}. Введите фактический остаток. / Fakt qoldig'ini kiriting.</p>
            </div>
          </div>
          <div className="card-body">
            <InventoryForm rows={rows} operationId={operationId} startedAt={startedAt} />
          </div>
        </section>
      ) : (
        <Notice icon="alert">
          {canEdit
            ? "Нет товаров в работе. / Tovarlar yo'q."
            : "Подтвердить инвентаризацию может только владелец. История ниже. / Inventarizatsiyani faqat egasi tasdiqlaydi."}
        </Notice>
      )}

      <section className="card">
        <div className="card-head">
          <div>
            <h2>История инвентаризаций</h2>
            <p>Последние 20 пересчётов с разницей по каждой позиции.</p>
          </div>
        </div>
        {sessions.length === 0 ? (
          <Empty title="Инвентаризаций пока нет" text="После первого пересчёта здесь появится история с расхождениями." icon="layers" />
        ) : (
          <div className="card-body">
            {sessions.map((s) => {
              const changed = s.items.filter((i) => i.difference !== 0).length;
              return (
                <details className="panel" key={s.id} style={{ marginBottom: 10 }}>
                  <summary>
                    <Icon name="layers" size={16} /> <span className="chev">▶</span>
                    <span style={{ flex: 1 }}>{fmtDateTime(s.createdAt)} · {s.user.name}</span>
                    <Badge tone={changed ? "warn" : "success"}>
                      {changed ? `Изменено позиций: ${changed}` : "Без расхождений"}
                    </Badge>
                  </summary>
                  <div className="panel-body">
                    {s.note ? <p className="small muted">{s.note}</p> : null}
                    <div className="table-wrap">
                      <table className="compact">
                        <thead>
                          <tr>
                            <th>Товар</th>
                            <th className="right">Было</th>
                            <th className="right">Стало</th>
                            <th className="right">Разница</th>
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
