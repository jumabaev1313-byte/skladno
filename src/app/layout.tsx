import type { Metadata, Viewport } from "next";
import "./globals.css";

const baseUrl = process.env.APP_URL || "https://skladno-lovat.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: {
    default: "Складно — складской учёт в Telegram",
    template: "%s — Складно",
  },
  description: "Учёт склада и остатков для небольших магазинов и складов. Приход, расход и отчёты — прямо в Telegram.",
  applicationName: "Складно",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#186048",
};

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
