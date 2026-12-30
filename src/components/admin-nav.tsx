"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "Обзор", exact: true },
  { href: "/admin/companies", label: "Компании" },
  { href: "/admin/links", label: "Ссылки активации" },
  { href: "/admin/finance", label: "Финансы" },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <div className="tabs" style={{ marginBottom: 16 }} role="navigation" aria-label="Разделы админ-панели">
      {ITEMS.map((item) => {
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
