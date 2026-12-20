"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icon";
import { logoutAction } from "@/app/actions";

type NavItem = { href: string; label: string; icon: IconName; badge?: number };

const MAIN: NavItem[] = [
  { href: "/dashboard", label: "Обзор", icon: "grid" },
  { href: "/products", label: "Товары и остатки", icon: "box" },
  { href: "/inventory", label: "Инвентаризация", icon: "layers" },
  { href: "/purchases", label: "Список закупок", icon: "orders" },
  { href: "/movements", label: "Движения", icon: "swap" },
  { href: "/orders", label: "Заказы", icon: "orders" },
  { href: "/staff", label: "Сотрудники", icon: "users" },
  { href: "/reports", label: "Отчёты", icon: "chart" },
];

const FOOT: NavItem[] = [
  { href: "/settings", label: "Настройки", icon: "settings" },
  { href: "/help", label: "Помощь", icon: "help" },
];

const TITLES: Record<string, string> = {
  "/dashboard": "Обзор",
  "/products": "Товары и остатки",
  "/inventory": "Инвентаризация",
  "/purchases": "Список закупок",
  "/movements": "Движения",
  "/orders": "Заказы",
  "/staff": "Сотрудники",
  "/reports": "Отчёты",
  "/settings": "Настройки",
  "/new": "Новая операция",
  "/help": "Помощь",
};

function sectionTitle(pathname: string) {
  if (TITLES[pathname]) return TITLES[pathname];
  const base = "/" + (pathname.split("/")[1] ?? "");
  return TITLES[base] ?? "Рабочее пространство";
}

function isActive(href: string, pathname: string) {
  return href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(href + "/");
}

export function AppShell({
  children,
  user,
  company,
  lowCount = 0,
}: {
  children: React.ReactNode;
  user: { name: string; role: string };
  company: string;
  lowCount?: number;
}) {
  const pathname = usePathname();
  const title = sectionTitle(pathname);
  const initial = (user.name || "?").trim().charAt(0).toUpperCase();
  const isDemo = user.role === "viewer";
  const roleLabel = isDemo ? "Демо-доступ" : user.role === "owner" ? "Кабинет владельца" : user.role === "warehouse" ? "Кладовщик" : user.role === "manager" ? "Менеджер" : "Производство";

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
            <span className="brand-tag">Порядок в каждом движении</span>
          </span>
        </Link>

        <div className="company">
          <span className="company-ico"><Icon name="building" size={17} /></span>
          <span style={{ minWidth: 0 }}>
            <b className="truncate">{company}</b>
            <small>Основной склад</small>
          </span>
        </div>

        <nav className="nav">
          {nav.map((i) => {
            const active = isActive(i.href, pathname);
            return (
              <Link key={i.href} href={i.href} title={i.label} aria-current={active ? "page" : undefined} className={`nav-link${active ? " active" : ""}`}>
                <Icon name={i.icon} size={18} className="ico" />
                <span>{i.label}</span>
                {i.badge ? <span className="badge-count">{i.badge}</span> : null}
              </Link>
            );
          })}
          <div className="nav-sep" />
          {FOOT.map((i) => {
            const active = isActive(i.href, pathname);
            return (
              <Link key={i.href} href={i.href} title={i.label} aria-current={active ? "page" : undefined} className={`nav-link${active ? " active" : ""}`}>
                <Icon name={i.icon} size={18} className="ico" />
                <span>{i.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="owner-card">
            <span className="avatar">{initial}</span>
            <span style={{ minWidth: 0 }}>
              <b className="truncate">{roleLabel}</b>
              <small>{isDemo ? "Только просмотр" : user.role === "owner" ? "Полный доступ" : "Рабочий доступ"}</small>
            </span>
            <form action={logoutAction}>
              <button className="icon-btn" title="Выйти" aria-label="Выйти"><Icon name="logout" size={17} /></button>
            </form>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span className="root">Рабочее пространство</span>
            <span className="sep root">/</span>
            <b>{title}</b>
          </div>
          <div className="top-actions">
            {isDemo && (
              <span className="badge info" title="Изменения в демо-режиме недоступны">Демо-режим</span>
            )}
            {exportKind && (
              <a className="btn" href={`/api/export/${exportKind}`} title="Экспорт в Excel">
                <Icon name="download" size={16} />
                <span>Экспорт в Excel</span>
              </a>
            )}
            {!isDemo && (
              <Link href="/new" className="btn btn-primary" title="Новая операция">
                <Icon name="plus" size={16} />
                <span>Новая операция</span>
              </Link>
            )}
            <form action={logoutAction} className="mobile-only">
              <button className="icon-btn" title="Выйти" aria-label="Выйти"><Icon name="logout" size={18} /></button>
            </form>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
