import "./globals.css";
import { me } from "@/lib/session";
import { prisma } from "@/lib/db";
import { AppShell } from "@/components/app-shell";

export const metadata = { title: "Складно — складской учёт", description: "Учёт склада с Telegram-ботом" };

export default async function Root({ children }: { children: React.ReactNode }) {
  const u = await me();
  if (!u) return <html lang="ru"><body>{children}</body></html>;

  const [company, products] = await Promise.all([
    prisma.company.findUnique({ where: { id: u.companyId }, select: { name: true } }),
    prisma.product.findMany({
      where: { companyId: u.companyId, isArchived: false },
      select: { minStock: true, stock: { select: { quantity: true } } },
    }),
  ]);
  const lowCount = products.filter((p) => p.minStock > 0 && (p.stock?.quantity ?? 0) <= p.minStock).length;

  return (
    <html lang="ru">
      <body>
        <AppShell user={{ name: u.name, role: u.role }} company={company?.name ?? "Компания"} lowCount={lowCount}>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
