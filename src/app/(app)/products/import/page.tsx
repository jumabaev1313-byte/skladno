import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Notice, PageHead } from "@/components/ui";
import { ImportProducts } from "@/components/import-products";

export const dynamic = "force-dynamic";

export default async function Page() {
  const u = await need();
  const products = await prisma.product.findMany({
    where: { companyId: u.companyId },
    select: { name: true },
  });
  const canImport = u.role === "owner" || u.role === "warehouse";

  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <Link href="/products" className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} /> Товары и остатки
        </Link>
      </div>
      <PageHead
        title="Импорт из Excel"
        subtitle="Загрузите таблицу — мы покажем, что получится, и создадим товары вместе с начальными остатками."
      />

      {canImport ? (
        <ImportProducts existingNames={products.map((p) => p.name)} />
      ) : (
        <section className="card card-pad">
          <Notice tone="warn">
            Импорт доступен владельцу и кладовщику. Вы вошли с ролью «{u.role === "viewer" ? "демо-доступ" : "менеджер/производство"}».
          </Notice>
          <div style={{ marginTop: 14 }}>
            <Link href="/products" className="btn">Вернуться к товарам</Link>
          </div>
        </section>
      )}
    </>
  );
}
