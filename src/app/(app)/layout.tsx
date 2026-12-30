import { redirect } from "next/navigation";
import { me } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getLocale } from "@/lib/locale";
import { dict } from "@/lib/i18n";
import { AppShell } from "@/components/app-shell";
import { isMissingBillingColumnError, isPlatformAdmin, tariffState } from "@/lib/billing";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await me();
  if (!u) redirect("/login");

  const [company, products] = await Promise.all([
    prisma.company
      .findUnique({
        where: { id: u.companyId },
        select: { name: true, language: true, plan: true, paidUntil: true },
      })
      .catch(async (error) => {
        // Код выкатили до SQL-миграции: колонки ещё нет — считаем срок не заданным (без ограничений).
        if (!isMissingBillingColumnError(error)) throw error;
        const c = await prisma.company.findUnique({
          where: { id: u.companyId },
          select: { name: true, language: true },
        });
        return c ? { ...c, plan: "trial", paidUntil: null as Date | null } : null;
      }),
    prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      select: { minStock: true, stock: { select: { quantity: true } } },
    }),
  ]);
  const paidUntil = company?.paidUntil ?? null;
  const locale = await getLocale(company?.language);
  const lowCount = products.filter((p) => p.minStock > 0 && (p.stock?.quantity ?? 0) <= p.minStock).length;

  return (
    <AppShell
      user={{ name: u.name, role: u.role }}
      company={company?.name ?? dict[locale].common.companyFallback}
      lowCount={lowCount}
      locale={locale}
      billing={{
        state: tariffState(paidUntil),
        paidUntil: paidUntil ? paidUntil.toISOString() : null,
      }}
      isPlatformAdmin={isPlatformAdmin(u.id)}
    >
      {children}
    </AppShell>
  );
}
