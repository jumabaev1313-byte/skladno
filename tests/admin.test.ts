import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SignJWT } from "jose";
import { sessionKey } from "../src/lib/token";
import { prisma } from "../src/lib/db";
import { AppError } from "../src/lib/movements";
import {
  createExpenseAction,
  createPlanLinkAction,
  extendCompanyPlanAction,
  revokePlanLinkAction,
} from "../src/app/actions";
import { AppShell } from "../src/components/app-shell";
import { AdminNav } from "../src/components/admin-nav";
import { dict } from "../src/lib/i18n";
import {
  ADMIN_TIMEZONE,
  formatMonthLabel,
  getAdminCompanies,
  getAdminOverview,
  getFinanceSummary,
  listExpenses,
  localDateToUtc,
  monthRange,
} from "../src/lib/admin-metrics";
import { createExpense } from "../src/lib/admin-actions";
import AdminOverviewPage from "../src/app/(app)/admin/page";
import AdminCompaniesPage from "../src/app/(app)/admin/companies/page";
import AdminLinksPage from "../src/app/(app)/admin/links/page";
import AdminFinancePage from "../src/app/(app)/admin/finance/page";
import AdminLayout from "../src/app/(app)/admin/layout";

const { cookieStore, pathname } = vi.hoisted(() => ({
  cookieStore: new Map<string, string>(),
  pathname: { value: "/dashboard" },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (cookieStore.has(k) ? { name: k, value: cookieStore.get(k)! } : undefined),
    set: (k: string, v: string) => { cookieStore.set(k, v); },
    delete: (k: string) => { cookieStore.delete(k); },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  usePathname: () => pathname.value,
}));

async function signIn(sess: { id: string; companyId: string; role: string; name: string }) {
  const token = await new SignJWT({ ...sess })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(sessionKey());
  cookieStore.set("s", token);
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    if ("props" in node) {
      return Object.values((node as { props: Record<string, unknown> }).props).map(collectText).join(" ");
    }
    return Object.values(node as Record<string, unknown>).map(collectText).join(" ");
  }
  return "";
}

const ADMIN_PAGES = [
  ["AdminLayout", () => AdminLayout({ children: null })],
  ["AdminOverviewPage", () => AdminOverviewPage({ searchParams: Promise.resolve({}) })],
  ["AdminCompaniesPage", () => AdminCompaniesPage({ searchParams: Promise.resolve({}) })],
  ["AdminLinksPage", () => AdminLinksPage({ searchParams: Promise.resolve({}) })],
  ["AdminFinancePage", () => AdminFinancePage({ searchParams: Promise.resolve({}) })],
] as const;

let adminUid = "", adminCid = "", ownerUid = "", ownerCid = "";
let platformCid = "", productId = "";

const pushDb = (forceReset = false) =>
  promisify(execFile)(
    process.execPath,
    ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", ...(forceReset ? ["--force-reset"] : [])],
    { env: { ...process.env, DATABASE_URL: "file:./test.db" }, windowsHide: true },
  );

beforeAll(async () => {
  await pushDb(true);
}, 240_000);

beforeEach(async () => {
  process.env.PLATFORM_ADMIN_IDS = "";
  cookieStore.clear();
  pathname.value = "/dashboard";
  for (const m of [
    (prisma as any).expense,
    prisma.planLink,
    prisma.planPayment,
    prisma.inventoryItem,
    prisma.inventorySession,
    prisma.movement,
    prisma.orderItem,
    prisma.reservation,
    prisma.stock,
    prisma.order,
    prisma.product,
    prisma.user,
    prisma.company,
  ]) {
    await (m as any).deleteMany();
  }

  // Аккаунт владельца платформы из PLATFORM_ADMIN_IDS и его компания (исключаются из метрик по привязке к пользователю).
  const platform = await prisma.company.create({
    data: {
      name: "Platform",
      plan: "business",
      users: { create: [{ name: "platform-owner", role: "owner", passwordHash: "x" }] },
    },
    include: { users: true },
  });
  platformCid = platform.id;
  adminUid = platform.users[0].id;

  // Обычная компания, участвующая в метриках (её пользователь не входит в PLATFORM_ADMIN_IDS).
  const adminCompany = await prisma.company.create({
    data: {
      name: "Админ-компания",
      plan: "trial",
      users: { create: [{ name: "admin-company-user", role: "owner", passwordHash: "x" }] },
    },
    include: { users: true },
  });
  adminCid = adminCompany.id;

  const owner = await prisma.company.create({
    data: {
      name: "Обычная компания",
      plan: "trial",
      users: { create: [{ name: "owner-user", role: "owner", passwordHash: "x" }] },
      products: { create: [{ name: "Секретный товар", baseUnit: "шт." }] },
      orders: { create: [{ number: "O-1", clientName: "Секретный клиент" }] },
    },
    include: { users: true, products: true },
  });
  ownerCid = owner.id;
  ownerUid = owner.users[0].id;
  productId = owner.products[0].id;

  await prisma.movement.create({
    data: {
      companyId: ownerCid,
      userId: ownerUid,
      productId,
      type: "IN",
      quantity: 3,
      note: "Секретная заметка движения",
    },
  });

  process.env.PLATFORM_ADMIN_IDS = adminUid;
});

describe("доступ к /admin: только PLATFORM_ADMIN_IDS, иначе 404", () => {
  it("не админ получает 404 на всех страницах и layout /admin/*", async () => {
    process.env.PLATFORM_ADMIN_IDS = "";
    await signIn({ id: ownerUid, companyId: ownerCid, role: "owner", name: "owner-user" });
    for (const [, render] of ADMIN_PAGES) {
      await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });

  it("не вошедший перенаправляется на /login", async () => {
    cookieStore.clear();
    await expect(AdminOverviewPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("админ видит все страницы /admin/*", async () => {
    await signIn({ id: adminUid, companyId: platformCid, role: "owner", name: "platform-owner" });
    for (const [name, render] of ADMIN_PAGES) {
      if (name === "AdminLayout") continue;
      const text = collectText(await render());
      expect(text.length).toBeGreaterThan(0);
    }
    const overview = collectText(await AdminOverviewPage({ searchParams: Promise.resolve({}) }));
    expect(overview).toContain("Админ-панель");
    const companies = collectText(await AdminCompaniesPage({ searchParams: Promise.resolve({}) }));
    expect(companies).toContain("Обычная компания");
    expect(companies).not.toContain("Platform");
    const links = collectText(await AdminLinksPage({ searchParams: Promise.resolve({}) }));
    expect(links).toContain("Создать ссылку активации");
    const finance = collectText(await AdminFinancePage({ searchParams: Promise.resolve({}) }));
    expect(finance).toContain("Добавить расход");
  });

  it("пункт меню «Админ» показывается только администратору", async () => {
    expect(dict.ru.nav.admin).toBe("Админ");
    const base = {
      children: null,
      user: { name: "owner-user", role: "owner" },
      company: "Обычная компания",
      locale: "ru" as const,
    };
    const regular = collectText(AppShell({ ...base, isPlatformAdmin: false }));
    expect(regular).not.toContain("Админ");
    const admin = collectText(AppShell({ ...base, isPlatformAdmin: true }));
    expect(admin).toContain("Админ");
  });

  it("не админ не может выполнить ни одно админское действие", async () => {
    process.env.PLATFORM_ADMIN_IDS = "";
    await signIn({ id: ownerUid, companyId: ownerCid, role: "owner", name: "owner-user" });

    const createLinkFd = new FormData();
    createLinkFd.set("plan", "start");
    createLinkFd.set("months", "1");
    createLinkFd.set("amount", "100000");
    const created = await createPlanLinkAction({ code: null, error: null }, createLinkFd);
    expect(created.code).toBeNull();
    expect(created.error).toContain("только");

    const revokeFd = new FormData();
    revokeFd.set("linkId", "some-link");
    await expect(revokePlanLinkAction(revokeFd)).rejects.toThrow("NEXT_REDIRECT:/admin/links?e=");

    const extendFd = new FormData();
    extendFd.set("companyId", ownerCid);
    extendFd.set("plan", "business");
    extendFd.set("months", "1");
    extendFd.set("amount", "100000");
    extendFd.set("method", "transfer");
    await expect(extendCompanyPlanAction(extendFd)).rejects.toThrow("NEXT_REDIRECT:/admin/companies?company=");

    const expenseFd = new FormData();
    expenseFd.set("date", "2026-06-10");
    expenseFd.set("category", "hosting");
    expenseFd.set("amount", "100000");
    await expect(createExpenseAction(expenseFd)).rejects.toThrow("NEXT_REDIRECT:/admin/finance?e=");
    expect(await (prisma as any).expense.count()).toBe(0);
  });
});

describe("метрики обзора: границы месяцев Asia/Tashkent, MRR, статусы", () => {
  it("месячные границы строго по Asia/Tashkent (UTC+5)", () => {
    expect(ADMIN_TIMEZONE).toBe("Asia/Tashkent");
    const r = monthRange("2026-06");
    expect(r.start.toISOString()).toBe("2026-05-31T19:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-06-30T19:00:00.000Z");
    expect(localDateToUtc("2026-06-10")!.toISOString()).toBe("2026-06-09T19:00:00.000Z");
    expect(formatMonthLabel("2026-06")).toBe("июнь 2026");
  });

  it("выручка текущего/прошлого месяца не захватывает соседние месяцы и исключает Platform", async () => {
    const pay = (companyId: string, amount: number, createdAt: Date, plan = "business", months = 1) =>
      prisma.planPayment.create({
        data: { companyId, plan, months, amount, method: "transfer", createdBy: adminUid, createdAt },
      });
    // Июнь по Ташкенту: [2026-05-31T19:00Z, 2026-06-30T19:00Z)
    await pay(ownerCid, 100, new Date("2026-05-31T18:59:59.999Z")); // май
    await pay(ownerCid, 200, new Date("2026-05-31T19:00:00.000Z")); // июнь, старт
    await pay(adminCid, 300, new Date("2026-06-15T12:00:00.000Z")); // июнь
    await pay(ownerCid, 400, new Date("2026-06-30T18:59:59.999Z")); // июнь, конец
    await pay(ownerCid, 500, new Date("2026-06-30T19:00:00.000Z")); // июль
    await pay(platformCid, 999999, new Date("2026-06-10T10:00:00.000Z")); // исключён

    const o = await getAdminOverview(new Date("2026-06-20T10:00:00.000Z"));
    expect(o.revenueCurrent).toBe(900);
    expect(o.salesCurrent).toBe(3);
    expect(o.revenueByMonth.find((m) => m.month === "2026-06")).toEqual({ month: "2026-06", revenue: 900, count: 3 });
    expect(o.revenueByMonth).toHaveLength(12);
    expect(o.excludedPlatform).toBe(true);

    const prev = await getAdminOverview(new Date("2026-05-20T10:00:00.000Z"));
    expect(prev.revenueCurrent).toBe(100);
    expect(o.revenuePrev).toBe(100);
  });

  it("исключение привязано к компаниям PLATFORM_ADMIN_IDS, а не к названию «Platform»", async () => {
    // Регистрант с названием «Platform» не должен выпадать из метрик.
    const namesake = await prisma.company.create({
      data: { name: "Platform", plan: "start", paidUntil: new Date("2026-09-01T10:00:00.000Z") },
    });
    await prisma.planPayment.create({
      data: {
        companyId: namesake.id, plan: "start", months: 1, amount: 777000,
        method: "transfer", createdBy: adminUid, createdAt: new Date("2026-06-12T10:00:00.000Z"),
      },
    });
    // Компания пользователя из PLATFORM_ADMIN_IDS исключается независимо от названия.
    await prisma.company.update({ where: { id: platformCid }, data: { name: "Служебная" } });
    await prisma.planPayment.create({
      data: {
        companyId: platformCid, plan: "business", months: 1, amount: 999999,
        method: "transfer", createdBy: adminUid, createdAt: new Date("2026-06-12T10:00:00.000Z"),
      },
    });

    const o = await getAdminOverview(new Date("2026-06-20T10:00:00.000Z"));
    expect(o.companiesTotal).toBe(3); // adminCid, ownerCid, namesake; platformCid исключён
    expect(o.revenueCurrent).toBe(777000);
    expect(o.excludedPlatform).toBe(true);

    const rows = await getAdminCompanies(new Date("2026-06-20T10:00:00.000Z"));
    expect(rows.map((r) => r.id)).toContain(namesake.id);
    expect(rows.map((r) => r.id)).not.toContain(platformCid);

    const finance = await getFinanceSummary(new Date("2026-06-20T10:00:00.000Z"));
    expect(finance.current.revenue).toBe(777000);
  });

  it("счётчики статусов непересекаются, MRR и конверсия считаются по платёжным данным", async () => {
    const now = new Date("2026-06-15T10:00:00.000Z");
    // trial активный
    await prisma.company.update({ where: { id: ownerCid }, data: { plan: "trial", paidUntil: new Date("2026-06-25T10:00:00.000Z") } });
    // оплаченный активный (2 платежа: последний 3 месяца × 300000 → MRR 100000)
    await prisma.company.update({ where: { id: adminCid }, data: { plan: "business", paidUntil: new Date("2026-09-01T10:00:00.000Z") } });
    await prisma.planPayment.create({
      data: { companyId: adminCid, plan: "start", months: 1, amount: 100000, method: "transfer", createdBy: adminUid, createdAt: new Date("2026-01-01T10:00:00.000Z") },
    });
    await prisma.planPayment.create({
      data: { companyId: adminCid, plan: "business", months: 3, amount: 300000, method: "transfer", createdBy: adminUid, createdAt: new Date("2026-06-01T10:00:00.000Z") },
    });
    // истекает в течение 7 дней
    const expiring = await prisma.company.create({
      data: { name: "Истекает", plan: "start", paidUntil: new Date("2026-06-20T10:00:00.000Z") },
    });
    // просрочен
    const expired = await prisma.company.create({
      data: { name: "Просрочен", plan: "pro", paidUntil: new Date("2026-06-01T10:00:00.000Z") },
    });
    await prisma.planPayment.create({
      data: { companyId: expired.id, plan: "pro", months: 1, amount: 500000, method: "transfer", createdBy: adminUid, createdAt: new Date("2026-05-01T10:00:00.000Z") },
    });

    const o = await getAdminOverview(now);
    expect(o.companiesTotal).toBe(4); // Platform исключён
    expect(o.companiesTrial).toBe(1);
    expect(o.companiesPaidActive).toBe(1);
    expect(o.companiesExpiring7d).toBe(1);
    expect(o.companiesExpired).toBe(1);
    expect(o.companiesTrial + o.companiesPaidActive + o.companiesExpiring7d + o.companiesExpired).toBe(o.companiesTotal);
    expect(o.mrr).toBe(100000); // только активный платный, просроченный не учитывается
    expect(o.conversionTrialToPaid).toBe(50); // 2 из 4 компаний имеют оплату
    expect(o.salesByPlan).toEqual([{ plan: "business", count: 1, revenue: 300000 }]);
  });

  it("новые регистрации за 30 дней считаются по дате активации ссылки", async () => {
    await prisma.planLink.create({
      data: {
        tokenHash: "hash-for-registration-test",
        plan: "start",
        months: 1,
        amount: 100000,
        expiresAt: new Date("2026-07-01T00:00:00.000Z"),
        usedAt: new Date("2026-06-10T10:00:00.000Z"),
        usedByCompanyId: ownerCid,
        createdBy: adminUid,
      },
    });
    const o = await getAdminOverview(new Date("2026-06-20T10:00:00.000Z"));
    expect(o.newRegistrations30d).toBe(1);
    const rows = await getAdminCompanies(new Date("2026-06-20T10:00:00.000Z"));
    expect(rows.find((r) => r.id === ownerCid)?.registeredAt?.toISOString()).toBe("2026-06-10T10:00:00.000Z");
    expect(rows.find((r) => r.id === adminCid)?.registeredAt).toBeNull();
    expect(rows.find((r) => r.id === ownerCid)?.movements30d).toBe(1);
  });
});

describe("расходы: только добавление, отрицательная корректировка, отказ при отсутствии таблицы", () => {
  it("createExpenseAction/add-only: запись и корректировка отрицательной суммой, без update/delete в коде", async () => {
    await signIn({ id: adminUid, companyId: platformCid, role: "owner", name: "platform-owner" });
    const fd = new FormData();
    fd.set("date", "2026-06-10");
    fd.set("category", "hosting");
    fd.set("amount", "500000");
    fd.set("note", "Хостинг июнь");
    await expect(createExpenseAction(fd)).rejects.toThrow("NEXT_REDIRECT:/admin/finance?ok=");

    const rows = await listExpenses();
    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(500000);
    expect(rows[0].category).toBe("hosting");
    expect(rows[0].createdBy).toBe(adminUid);

    const corr = new FormData();
    corr.set("date", "2026-06-10");
    corr.set("category", "hosting");
    corr.set("amount", "-200000");
    corr.set("note", "Корректировка");
    await expect(createExpenseAction(corr)).rejects.toThrow("NEXT_REDIRECT:/admin/finance?ok=");
    await expect(createExpense({ actorUserId: adminUid, date: localDateToUtc("2026-06-10")!, category: "domain", amount: 0 }))
      .rejects.toThrow(AppError);
    await expect(createExpense({ actorUserId: adminUid, date: localDateToUtc("2026-06-10")!, category: "unknown", amount: 100 }))
      .rejects.toThrow(AppError);

    const summary = await getFinanceSummary(new Date("2026-06-20T10:00:00.000Z"));
    expect(summary.expensesAvailable).toBe(true);
    expect(summary.current.expenses).toBe(300000);
    expect(summary.byCategoryCurrent).toEqual([{ category: "hosting", amount: 300000 }]);

    // SQL-миграция запрещает UPDATE/DELETE на уровне БД; в коде нет путей изменения/удаления.
    const sql = readFileSync(path.resolve("prisma/manual-migrations/2026-12-30-expense-append-only.sql"), "utf8");
    expect(sql).toContain('CREATE TRIGGER "Expense_append_only"');
    expect(sql).toContain("BEFORE UPDATE OR DELETE");
    expect(sql).toContain("RAISE EXCEPTION");
    const adminActions = readFileSync(path.resolve("src/lib/admin-actions.ts"), "utf8");
    const appActions = readFileSync(path.resolve("src/app/actions.ts"), "utf8");
    expect(adminActions).not.toMatch(/expense\.(update|delete|upsert|updateMany|deleteMany)/);
    expect(appActions).not.toMatch(/expense\.(update|delete|upsert|updateMany|deleteMany)/);
  });

  it("доход/расход/прибыль по месяцам и деградация при отсутствии таблицы Expense", async () => {
    await signIn({ id: adminUid, companyId: platformCid, role: "owner", name: "platform-owner" });
    await prisma.planPayment.create({
      data: {
        companyId: ownerCid, plan: "business", months: 1, amount: 1000000,
        method: "transfer", createdBy: adminUid, createdAt: new Date("2026-06-05T10:00:00.000Z"),
      },
    });
    await prisma.$executeRawUnsafe('INSERT INTO "Expense" ("id","date","category","amount","createdBy","createdAt") VALUES (?,?,?,?,?,?)',
      "exp-test-1", new Date("2026-06-08T00:00:00.000Z"), "ads", 250000, adminUid, new Date("2026-06-08T10:00:00.000Z"));
    const ok = await getFinanceSummary(new Date("2026-06-20T10:00:00.000Z"));
    expect(ok.current.revenue).toBe(1000000);
    expect(ok.current.expenses).toBe(250000);
    expect(ok.current.profit).toBe(750000);

    // Имитация состояния до применения SQL-миграции.
    await prisma.$executeRawUnsafe('DROP TABLE IF EXISTS "Expense"');
    const degraded = await getFinanceSummary(new Date("2026-06-20T10:00:00.000Z"));
    expect(degraded.expensesAvailable).toBe(false);
    expect(degraded.current.revenue).toBe(1000000);
    expect(await listExpenses()).toEqual([]);
    await expect(createExpense({ actorUserId: adminUid, date: new Date("2026-06-10T00:00:00.000Z"), category: "ads", amount: 100 }))
      .rejects.toThrow("Таблица расходов ещё не создана");

    const finance = collectText(await AdminFinancePage({ searchParams: Promise.resolve({}) }));
    expect(finance).toContain("Таблица расходов ещё не создана");
    expect(finance).not.toContain("Добавить расход");
    for (const [name, render] of ADMIN_PAGES) {
      if (name === "AdminLayout") continue;
      await expect(render()).resolves.toBeTruthy();
    }
    await pushDb(false);
  }, 120_000);
});

describe("приватность и логирование админских действий", () => {
  it("в ответах /admin нет названий товаров, заметок движений и клиентов", async () => {
    await signIn({ id: adminUid, companyId: platformCid, role: "owner", name: "platform-owner" });
    const secrets = ["Секретный товар", "Секретная заметка движения", "Секретный клиент"];
    const data = JSON.stringify([
      await getAdminOverview(),
      await getAdminCompanies(),
      await getFinanceSummary(),
      await listExpenses(),
    ]);
    for (const s of secrets) expect(data).not.toContain(s);
    for (const [, render] of ADMIN_PAGES.slice(1)) {
      const text = collectText(await render());
      for (const s of secrets) expect(text).not.toContain(s);
    }
  });

  it("журнал админских действий содержит кто/что/когда без кодов ссылок и персональных данных", async () => {
    await signIn({ id: adminUid, companyId: platformCid, role: "owner", name: "platform-owner" });
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const fd = new FormData();
      fd.set("date", "2026-06-10");
      fd.set("category", "database");
      fd.set("amount", "150000");
      fd.set("note", "Не должно попасть в лог");
      await expect(createExpenseAction(fd)).rejects.toThrow("NEXT_REDIRECT:/admin/finance?ok=");
      expect(spy).toHaveBeenCalledTimes(1);
      const [tag, entry] = spy.mock.calls[0] as [string, Record<string, unknown>];
      expect(tag).toBe("[admin-action]");
      expect(entry.actorUserId).toBe(adminUid);
      expect(entry.action).toBe("expense.create");
      expect(typeof entry.at).toBe("string");
      const serialized = JSON.stringify(entry);
      expect(serialized).not.toContain("Не должно попасть в лог");
      expect(serialized).not.toContain("admin-user");
      expect(serialized).not.toContain("Обычная компания");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("/admin RU/UZ", () => {
  it("все страницы и навигация переводятся на UZ без кириллицы в видимом тексте", async () => {
    await signIn({ id: adminUid, companyId: platformCid, role: "owner", name: "platform-owner" });
    cookieStore.set("ui_lang", "uz");
    pathname.value = "/admin";

    const nav = renderToStaticMarkup(createElement(AdminNav, { labels: dict.uz.admin }));
    expect(nav).toContain("Umumiy ko‘rinish");
    expect(nav).not.toMatch(/[А-Яа-яЁё]/);

    for (const [name, render] of ADMIN_PAGES.slice(1)) {
      const html = renderToStaticMarkup(await render() as any);
      const visible = html
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replaceAll("Админ-компания", "")
        .replaceAll("Обычная компания", "");
      expect(visible, `${name}: кириллица в UZ`).not.toMatch(/[А-Яа-яЁё]/);
      expect(visible, `${name}: пустой рендер`).toBeTruthy();
    }

    const companies = renderToStaticMarkup(await AdminCompaniesPage({ searchParams: Promise.resolve({}) }) as any);
    expect(companies).toMatch(/value="start"[^>]*>Start</);
    expect(companies).toMatch(/value="business"[^>]*>Biznes</);
    expect(companies).not.toContain('value="pro"');
    expect(formatMonthLabel("2026-06", "uz")).toBe("Iyun 2026");
    expect(dict.ru.admin.statRevenueCurrent).toBe("Выручка за текущий месяц");
  });
});
