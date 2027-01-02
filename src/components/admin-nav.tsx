"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Dict } from "@/lib/i18n";

export function AdminNav({ labels }: { labels: Dict["admin"] }) {
  const pathname = usePathname();
  const items = [
    { href: "/admin", label: labels.navOverview, exact: true },
    { href: "/admin/companies", label: labels.navCompanies },
    { href: "/admin/links", label: labels.navLinks },
    { href: "/admin/finance", label: labels.navFinance },
  ];
  return (
    <div className="tabs" style={{ marginBottom: 16 }} role="navigation" aria-label={labels.navAria}>
      {items.map((item) => {
        const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`tab${active ? " active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}
