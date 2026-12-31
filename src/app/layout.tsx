import type { Metadata, Viewport } from "next";
import { getLocale } from "@/lib/locale";
import { me } from "@/lib/session";
import { prisma } from "@/lib/db";
import { dict } from "@/lib/i18n";
import "./globals.css";

const baseUrl = process.env.APP_URL || "https://skladno-lovat.vercel.app";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const m = dict[locale].meta;
  return {
    metadataBase: new URL(baseUrl),
    title: {
      default: m.titleDefault,
      template: m.titleTemplate,
    },
    description: m.description,
    applicationName: m.applicationName,
  };
}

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
