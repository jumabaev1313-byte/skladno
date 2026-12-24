import type { Metadata, Viewport } from "next";
import { getLocale } from "@/lib/locale";
import { me } from "@/lib/session";
import { prisma } from "@/lib/db";
import "./globals.css";

const baseUrl = process.env.APP_URL || "https://skladno-lovat.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "Складно — складской учёт / Ombor hisobi",
    template: "%s — Складно",
  },
  description:
    "Учёт склада и остатков для небольших магазинов и складов. Приход, расход и отчёты — прямо в Telegram. / Kichik do‘kon va omborlar uchun qoldiq hisobi.",
  applicationName: "Складно",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#186048",
};

export default async function Root({ children }: { children: React.ReactNode }) {
  const u = await me();
  const company = u ? await prisma.company.findUnique({ where: { id: u.companyId }, select: { language: true } }) : null;
  const locale = await getLocale(company?.language);
  return (
    <html lang={locale}>
      <body>{children}</body>
    </html>
  );
}
