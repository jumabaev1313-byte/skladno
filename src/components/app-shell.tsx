"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icon";
import { logoutAction } from "@/app/actions";
import { LanguageSwitch } from "./language-switch";
import { dict, type Dict, type Locale } from "@/lib/i18n";
import { fmtDate } from "@/lib/format";
import type { TariffState } from "@/lib/billing";

type NavKey = keyof Dict["nav"];
type NavItem = { href: string; key: NavKey; icon: IconName; badge?: number };

const MAIN: NavItem[] = [
  { href: "/dashboard", key: "dashboard", icon: "grid" },
  { href: "/products", key: "products", icon: "box" },
  { href: "/inventory", key: "inventory", icon: "layers" },
  { href: "/purchases", key: "purchases", icon: "orders" },
  { href: "/movements", key: "movements", icon: "swap" },
  { href: "/orders", key: "orders", icon: "orders" },
  { href: "/staff", key: "staff", icon: "users" },
  { href: "/reports", key: "reports", icon: "chart" },
];

const FOOT: NavItem[] = [
  { href: "/admin", key: "admin", icon: "shield" },
  { href: "/settings", key: "settings", icon: "settings" },
  { href: "/tariff", key: "tariff", icon: "tag" },
  { href: "/help", key: "help", icon: "help" },
];

const TITLES: Record<string, NavKey> = {
  "/dashboard": "dashboard",
  "/products": "products",
  "/inventory": "inventory",
  "/purchases": "purchases",
  "/movements": "movements",
  "/orders": "orders",
  "/staff": "staff",
  "/reports": "reports",
  "/settings": "settings",
  "/tariff": "tariff",
  "/admin": "admin",
  "/new": "new",
  "/help": "help",
};

function sectionTitle(pathname: string, d: Dict) {
  if (TITLES[pathname]) return d.nav[TITLES[pathname]];
  const base = "/" + (pathname.split("/")[1] ?? "");
  return TITLES[base] ? d.nav[TITLES[base]] : d.workspace;
}

function isActive(href: string, pathname: string) {
  return href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(href + "/");
}

export function AppShell({
  children,
  user,
  company,
  lowCount = 0,
  locale = "ru",
  billing,
  isPlatformAdmin = false,
}: {
  children: React.ReactNode;
  user: { name: string; role: string };
  company: string;
  lowCount?: number;
  locale?: Locale;
  billing?: { state: TariffState; paidUntil: string | null };
  isPlatformAdmin?: boolean;
}) {
  const pathname = usePathname();
  const d = dict[locale];
  const title = sectionTitle(pathname, d);
  const initial = (user.name || "?").trim().charAt(0).toUpperCase();
  const isDemo = user.role === "viewer";
  const roleLabel = isDemo
    ? d.demoAccess
    : user.role === "owner"
      ? d.ownerCabinet
      : user.role === "warehouse"
        ? d.warehouseRole
        : user.role === "manager"
          ? d.managerRole
          : d.productionRole;

  const exportKind = isDemo
    ? null
    : pathname === "/products" ? "products" : pathname === "/purchases" ? "purchases" : pathname === "/movements" || pathname === "/reports" ? "movements" : pathname === "/orders" ? "orders" : null;

  const nav = MAIN.map((i) => (i.href === "/products" && lowCount > 0 ? { ...i, badge: lowCount } : i));

  return (
    <div className="app">
      <aside className="sidebar">
        <Link href="/dashboard" className="brand">
          <span className="brand-mark"><Icon name="box" size={20} /></span>
          <span>
            <span className="brand-name">складно</span>
            <span className="brand-tag">{d.brandTag}</span>
          </span>
        </Link>

        <div className="company">
          <span className="company-ico"><Icon name="building" size={17} /></span>
          <span style={{ minWidth: 0 }}>
            <b className="truncate">{company}</b>
            <small>{d.mainWarehouse}</small>
          </span>
        </div>

        <nav className="nav">
          {nav.map((i) => {
            const active = isActive(i.href, pathname);
            const label = d.nav[i.key];
            return (
              <Link key={i.href} href={i.href} title={label} aria-current={active ? "page" : undefined} className={`nav-link${active ? " active" : ""}`}>
                <Icon name={i.icon} size={18} className="ico" />
                <span>{label}</span>
                {i.badge ? <span className="badge-count">{i.badge}</span> : null}
              </Link>
            );
          })}
          <div className="nav-sep" />
          {FOOT.filter((i) =>
            (i.href !== "/tariff" || user.role === "owner") &&
            (i.href !== "/admin" || isPlatformAdmin),
          ).map((i) => {
            const active = isActive(i.href, pathname);
            const label = d.nav[i.key];
            return (
              <Link key={i.href} href={i.href} title={label} aria-current={active ? "page" : undefined} className={`nav-link${active ? " active" : ""}`}>
                <Icon name={i.icon} size={18} className="ico" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="owner-card">
            <span className="avatar">{initial}</span>
            <span style={{ minWidth: 0 }}>
              <b className="truncate">{roleLabel}</b>
              <small>{isDemo ? d.viewOnly : user.role === "owner" ? d.fullAccess : d.workAccess}</small>
            </span>
            <form action={logoutAction}>
              <button className="icon-btn" title={d.logout} aria-label={d.logout}><Icon name="logout" size={17} /></button>
            </form>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span className="root">{d.workspace}</span>
            <span className="sep root">/</span>
            <b>{title}</b>
          </div>
          <div className="top-actions">
            <LanguageSwitch locale={locale} />
            {isDemo && (
              <span className="badge info" title={d.demoHint}>{d.demoMode}</span>
            )}
            {exportKind && (
              <a className="btn" href={`/api/export/${exportKind}`} title={d.exportExcel}>
                <Icon name="download" size={16} />
                <span>{d.exportExcel}</span>
              </a>
            )}
            {!isDemo && !pathname.startsWith("/admin") && billing?.state !== "expired" && (
              <Link href="/new" className="btn btn-primary" title={d.newOperation}>
                <Icon name="plus" size={16} />
                <span>{d.newOperation}</span>
              </Link>
            )}
            <form action={logoutAction} className="mobile-only">
              <button className="icon-btn" title={d.logout} aria-label={d.logout}><Icon name="logout" size={18} /></button>
            </form>
          </div>
        </header>
        <main className="content">
          {billing?.state === "expiring" || billing?.state === "expired" ? (
            <div
              className="notice warn"
              role={billing.state === "expired" ? "alert" : "status"}
              style={
                billing.state === "expired"
                  ? {
                      marginBottom: 16,
                      background: "var(--status-error-bg)",
                      borderColor: "var(--status-error-border)",
                      color: "var(--status-error-fg)",
                    }
                  : { marginBottom: 16 }
              }
            >
              <Icon name={billing.state === "expired" ? "alert" : "clock"} size={18} className="ico" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div>
                  {billing.state === "expired" ? d.billing.expiredBanner : d.billing.expiringBanner}
                  {billing.state === "expiring" && billing.paidUntil ? ` ${fmtDate(billing.paidUntil, locale)}` : ""}
                </div>
                {user.role === "owner" ? (
                  <div style={{ marginTop: 8 }}>
                    <Link href="/tariff" className="btn btn-sm">
                      {d.billing.openTariff}
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
