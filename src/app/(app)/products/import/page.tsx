import Link from "next/link";
import { prisma } from "@/lib/db";
import { need } from "@/lib/session";
import { Icon } from "@/components/icon";
import { Notice, PageHead } from "@/components/ui";
import { ImportProducts } from "@/components/import-products";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";

export default async function Page() {
  const u = await need();
  const locale = await getLocale();
  const d = dict[locale].importProducts;
  const c = dict[locale].common;
  const products = await prisma.product.findMany({
    where: { companyId: u.companyId },
    select: { name: true },
  });
  const canImport = u.role === "owner" || u.role === "warehouse";
  const roleText = u.role === "viewer" ? d.deniedDemo : d.deniedOther;

  return (
    <>
      <div style={{ marginBottom: 8 }}>
        <Link href="/products" className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} /> {c.backToProducts}
        </Link>
      </div>
      <PageHead title={d.pageTitle} subtitle={d.pageSubtitle} />

      {canImport ? (
        <ImportProducts existingNames={products.map((p) => p.name)} locale={locale} />
      ) : (
        <section className="card card-pad">
          <Notice tone="warn">{d.denied.replace("{role}", roleText)}</Notice>
          <div style={{ marginTop: 14 }}>
            <Link href="/products" className="btn">{c.backToProducts}</Link>
          </div>
        </section>
      )}
    </>
  );
}
