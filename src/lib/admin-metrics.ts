import { prisma } from "./db";
import { platformAdminIds, tariffState, type TariffState } from "./billing";
import { MONTHS_UZ, type Locale } from "./i18n";
import { localParts } from "./time";

// Границы месяцев для всех админских метрик — строго Asia/Tashkent.
export const ADMIN_TIMEZONE = "Asia/Tashkent";

/** Служебные компании определяются по пользователям из PLATFORM_ADMIN_IDS, а не по названию:
 *  любой регистрант с названием «Platform» не должен выпадать из метрик. */
async function platformCompanyIds(): Promise<Set<string>> {
  const ids = platformAdminIds();
  if (ids.length === 0) return new Set<string>();
  const users = await safe(
    () => prisma.user.findMany({ where: { id: { in: ids } }, select: { companyId: true } }),
    [] as Array<{ companyId: string }>,
  );
  return new Set(users.map((u) => u.companyId));
}

export type AdminCompanyRow = {
  id: string;
  name: string;
  plan: string;
  paidUntil: Date | null;
  /** Дата активации через ссылку (единственный доступный прокси регистрации; иначе null). */
  registeredAt: Date | null;
  status: TariffState;
  movements30d: number;
};

export type RevenueByMonth = { month: string; revenue: number; count: number };
export type SalesByPlan = { plan: string; count: number; revenue: number };

export type AdminOverview = {
  revenueCurrent: number;
  revenuePrev: number;
  salesCurrent: number;
  salesPrev: number;
  salesByPlan: SalesByPlan[];
  mrr: number;
  companiesTotal: number;
  companiesTrial: number;
  companiesPaidActive: number;
  companiesExpiring7d: number;
  companiesExpired: number;
  newRegistrations30d: number;
  conversionTrialToPaid: number; // процент 0–100
  revenueByMonth: RevenueByMonth[];
  excludedPlatform: boolean;
};

export type FinanceMonthRow = {
  month: string;
  revenue: number;
  expenses: number;
  profit: number;
  salesCount: number;
  expenseCount: number;
};

export type FinanceSummary = {
  months: FinanceMonthRow[];
  current: FinanceMonthRow;
  expensesAvailable: boolean;
  byCategoryCurrent: Array<{ category: string; amount: number }>;
};

export type ExpenseRow = {
  id: string;
  date: Date;
  category: string;
  amount: number;
  note: string | null;
  createdBy: string;
  createdAt: Date;
};

export const EXPENSE_CATEGORIES = ["hosting", "database", "domain", "ads", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<Locale, Record<ExpenseCategory, string>> = {
  ru: { hosting: "Хостинг", database: "База данных", domain: "Домен", ads: "Реклама", other: "Прочее" },
  uz: { hosting: "Xosting", database: "Ma’lumotlar bazasi", domain: "Domen", ads: "Reklama", other: "Boshqa" },
};

export function expenseCategoryLabel(category: string, locale: Locale = "ru"): string {
  return EXPENSE_CATEGORY_LABELS[locale][category as ExpenseCategory] ?? category;
}

function monthKeyFromDate(date: Date, timeZone = ADMIN_TIMEZONE): string {
  const p = localParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

function addMonthsToKey(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** UTC-момент, соответствующий местному полуночи y-m-d 00:00:00 в timeZone. */
function localMidnightUtc(year: number, month: number, day: number, timeZone = ADMIN_TIMEZONE): Date {
  const target = Date.UTC(year, month - 1, day, 0, 0, 0);
  const guess = new Date(target);
  const p = localParts(guess, timeZone);
  const offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - guess.getTime();
  let start = new Date(target - offset);
  const p2 = localParts(start, timeZone);
  const offset2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, p2.second) - start.getTime();
  start = new Date(target - offset2);
  return start;
}

export function localDateToUtc(dateStr: string, timeZone = ADMIN_TIMEZONE): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr ?? "").trim());
  if (!m) return null;
  const [year, month, day] = m.slice(1).map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null;
  }
  return localMidnightUtc(year, month, day, timeZone);
}

export function monthRange(key: string, timeZone = ADMIN_TIMEZONE): { start: Date; end: Date } {
  const [y, m] = key.split("-").map(Number);
  return {
    start: localMidnightUtc(y, m, 1, timeZone),
    end: localMidnightUtc(
      ...((() => {
        const [ny, nm] = addMonthsToKey(key, 1).split("-").map(Number);
        return [ny, nm, 1] as const;
      })()),
      timeZone,
    ),
  };
}

export function currentMonthKey(now: Date = new Date(), timeZone = ADMIN_TIMEZONE): string {
  return monthKeyFromDate(now, timeZone);
}

export function lastNMonthKeys(n: number, now: Date = new Date(), timeZone = ADMIN_TIMEZONE): string[] {
  const cur = currentMonthKey(now, timeZone);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(addMonthsToKey(cur, -i));
  return out;
}

export function isMissingExpenseTableError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "P2021" || code === "P2022";
}

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (isMissingExpenseTableError(e)) return fallback;
    throw e;
  }
}

function inRange(d: Date, r: { start: Date; end: Date }): boolean {
  return d >= r.start && d < r.end;
}

type CompanyBillingRow = {
  id: string;
  name: string;
  plan: string;
  paidUntil: Date | null;
};

type PaymentMetricRow = {
  companyId: string;
  plan: string;
  months: number;
  amount: number;
  createdAt: Date;
};

/** В схеме нет Company.createdAt/User.createdAt; датой регистрации служит первое использование ссылки активации. */
async function registrationDates(): Promise<Map<string, Date>> {
  const used = await safe(
    () => prisma.planLink.findMany({
      where: { usedAt: { not: null }, usedByCompanyId: { not: null } },
      select: { usedAt: true, usedByCompanyId: true },
    }),
    [] as Array<{ usedAt: Date | null; usedByCompanyId: string | null }>,
  );
  const map = new Map<string, Date>();
  for (const r of used) {
    if (!r.usedAt || !r.usedByCompanyId) continue;
    const prev = map.get(r.usedByCompanyId);
    if (!prev || r.usedAt < prev) map.set(r.usedByCompanyId, r.usedAt);
  }
  return map;
}

async function loadBillingRows(): Promise<{
  companies: CompanyBillingRow[];
  payments: PaymentMetricRow[];
  platformCount: number;
}> {
  const [companies, payments, platformIds] = await Promise.all([
    safe(
      () => prisma.company.findMany({
        select: { id: true, name: true, plan: true, paidUntil: true },
      }),
      [] as CompanyBillingRow[],
    ),
    safe(
      () => prisma.planPayment.findMany({
        select: { companyId: true, plan: true, months: true, amount: true, createdAt: true },
      }),
      [] as PaymentMetricRow[],
    ),
    platformCompanyIds(),
  ]);
  return {
    companies: companies.filter((c) => !platformIds.has(c.id)),
    payments: payments.filter((p) => !platformIds.has(p.companyId)),
    platformCount: platformIds.size,
  };
}

export async function getAdminOverview(now: Date = new Date()): Promise<AdminOverview> {
  const tz = ADMIN_TIMEZONE;
  const curKey = currentMonthKey(now, tz);
  const prevKey = addMonthsToKey(curKey, -1);
  const curRange = monthRange(curKey, tz);
  const prevRange = monthRange(prevKey, tz);
  const since30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [companyRows, regMap] = await Promise.all([
    loadBillingRows(),
    registrationDates(),
  ]);
  const { companies, payments, platformCount } = companyRows;

  const companiesTotal = companies.length;
  let companiesTrial = 0;
  let companiesPaidActive = 0;
  let companiesExpiring7d = 0;
  let companiesExpired = 0;
  let newRegistrations30d = 0;

  for (const c of companies) {
    const st = tariffState(c.paidUntil, now);
    if (st === "expired") companiesExpired++;
    else if (st === "expiring") companiesExpiring7d++;
    else if (c.plan === "trial") companiesTrial++;
    else companiesPaidActive++;
    const reg = regMap.get(c.id);
    if (reg && reg >= since30d) newRegistrations30d++;
  }

  // Конверсия trial→paid: доля компаний (все регистрируются с trial), у которых есть хотя бы одна запись об оплате.
  const paidCompanyIds = new Set(payments.map((p) => p.companyId));
  const conversionTrialToPaid =
    companiesTotal === 0 ? 0 : Math.round((paidCompanyIds.size / companiesTotal) * 100);

  const curPayments = payments.filter((p) => inRange(p.createdAt, curRange));
  const prevPayments = payments.filter((p) => inRange(p.createdAt, prevRange));
  const revenueCurrent = curPayments.reduce((s, p) => s + (p.amount || 0), 0);
  const revenuePrev = prevPayments.reduce((s, p) => s + (p.amount || 0), 0);
  const salesCurrent = curPayments.length;
  const salesPrev = prevPayments.length;

  const byPlanMap = new Map<string, SalesByPlan>();
  for (const p of curPayments) {
    const key = p.plan || "trial";
    const row = byPlanMap.get(key) ?? { plan: key, count: 0, revenue: 0 };
    row.count += 1;
    row.revenue += p.amount || 0;
    byPlanMap.set(key, row);
  }
  const salesByPlan = Array.from(byPlanMap.values()).sort((a, b) => a.plan.localeCompare(b.plan));

  // MRR (оценка): для каждой активной платной компании берём последний платёж и делим сумму на число месяцев.
  const latestPayment = new Map<string, PaymentMetricRow>();
  for (const p of payments) {
    const prev = latestPayment.get(p.companyId);
    if (!prev || p.createdAt >= prev.createdAt) latestPayment.set(p.companyId, p);
  }
  let mrr = 0;
  for (const c of companies) {
    if (c.plan === "trial" || tariffState(c.paidUntil, now) === "expired") continue;
    const lp = latestPayment.get(c.id);
    if (lp && lp.months > 0) mrr += Math.round((lp.amount || 0) / lp.months);
  }

  const keys = lastNMonthKeys(12, now, tz);
  const revMap = new Map<string, RevenueByMonth>();
  for (const k of keys) revMap.set(k, { month: k, revenue: 0, count: 0 });
  for (const p of payments) {
    const row = revMap.get(monthKeyFromDate(p.createdAt, tz));
    if (row) {
      row.revenue += p.amount || 0;
      row.count += 1;
    }
  }
  const revenueByMonth = keys.map((k) => revMap.get(k)!);

  return {
    revenueCurrent,
    revenuePrev,
    salesCurrent,
    salesPrev,
    salesByPlan,
    mrr,
    companiesTotal,
    companiesTrial,
    companiesPaidActive,
    companiesExpiring7d,
    companiesExpired,
    newRegistrations30d,
    conversionTrialToPaid,
    revenueByMonth,
    excludedPlatform: platformCount > 0,
  };
}

export async function getAdminCompanies(now: Date = new Date()): Promise<AdminCompanyRow[]> {
  const since30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [companies, regMap, platformIds] = await Promise.all([
    safe(
      () => prisma.company.findMany({
        select: { id: true, name: true, plan: true, paidUntil: true },
        orderBy: [{ name: "asc" }],
      }),
      [] as CompanyBillingRow[],
    ),
    registrationDates(),
    platformCompanyIds(),
  ]);
  const visible = companies.filter((c) => !platformIds.has(c.id));
  const ids = visible.map((c) => c.id);

  // Только агрегированное количество движений — без чтения товаров, позиций, клиентов и заказов.
  const countMap = new Map<string, number>();
  if (ids.length > 0) {
    const movementCounts = await safe(
      () => (prisma.movement as any).groupBy({
        by: ["companyId"],
        where: { companyId: { in: ids }, createdAt: { gte: since30d } },
        _count: { _all: true },
      }),
      [] as Array<{ companyId: string; _count: { _all: number } }>,
    );
    for (const r of movementCounts) countMap.set(r.companyId, r._count?._all ?? 0);
  }

  return visible.map((c) => ({
    id: c.id,
    name: c.name,
    plan: c.plan ?? "trial",
    paidUntil: c.paidUntil ?? null,
    registeredAt: regMap.get(c.id) ?? null,
    status: tariffState(c.paidUntil, now),
    movements30d: countMap.get(c.id) ?? 0,
  }));
}

export async function listExpenses(limit = 200): Promise<ExpenseRow[]> {
  return safe(async () => {
    const rows = await (prisma as any).expense.findMany({
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: limit,
      select: { id: true, date: true, category: true, amount: true, note: true, createdBy: true, createdAt: true },
    });
    return rows as ExpenseRow[];
  }, [] as ExpenseRow[]);
}

/** Доход (PlanPayment) и расходы (Expense) по месяцам за последние 12 месяцев в Asia/Tashkent. */
export async function getFinanceSummary(now: Date = new Date()): Promise<FinanceSummary> {
  const tz = ADMIN_TIMEZONE;
  const keys = lastNMonthKeys(12, now, tz);
  const range = monthRange(keys[keys.length - 1], tz);
  const endRange = monthRange(addMonthsToKey(keys[keys.length - 1], 1), tz);

  const [platformIds, payments] = await Promise.all([
    platformCompanyIds(),
    safe(
      () => prisma.planPayment.findMany({
        where: { createdAt: { gte: range.start, lt: endRange.end } },
        select: { amount: true, companyId: true, createdAt: true },
      }),
      [] as Array<{ amount: number; companyId: string; createdAt: Date }>,
    ),
  ]);
  const metricPayments = payments.filter((p) => !platformIds.has(p.companyId));

  const rows = new Map<string, FinanceMonthRow>();
  for (const k of keys) {
    rows.set(k, { month: k, revenue: 0, expenses: 0, profit: 0, salesCount: 0, expenseCount: 0 });
  }
  for (const p of metricPayments) {
    const row = rows.get(monthKeyFromDate(p.createdAt, tz));
    if (row) {
      row.revenue += p.amount || 0;
      row.salesCount += 1;
    }
  }

  let expensesAvailable = true;
  const byCategoryCurrent = new Map<string, number>();
  const curKey = keys[keys.length - 1];
  try {
    const expenses = await (prisma as any).expense.findMany({
      where: { date: { gte: range.start, lt: endRange.end } },
      select: { date: true, category: true, amount: true },
    }) as Array<{ date: Date; category: string; amount: number }>;
    for (const e of expenses) {
      const row = rows.get(monthKeyFromDate(e.date, tz));
      if (row) {
        row.expenses += e.amount || 0;
        row.expenseCount += 1;
      }
      if (monthKeyFromDate(e.date, tz) === curKey) {
        byCategoryCurrent.set(e.category, (byCategoryCurrent.get(e.category) ?? 0) + (e.amount || 0));
      }
    }
  } catch (e) {
    if (isMissingExpenseTableError(e)) {
      expensesAvailable = false;
    } else {
      throw e;
    }
  }

  const months = keys.map((k) => {
    const r = rows.get(k)!;
    return { ...r, profit: r.revenue - (expensesAvailable ? r.expenses : 0) };
  });
  return {
    months,
    current: months[months.length - 1],
    expensesAvailable,
    byCategoryCurrent: Array.from(byCategoryCurrent.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => a.category.localeCompare(b.category)),
  };
}

const MONTH_NAMES_RU = [
  "январь", "февраль", "март", "апрель", "май", "июнь",
  "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь",
];

const MONTH_NAMES_UZ = MONTHS_UZ.map((name) => name.charAt(0).toUpperCase() + name.slice(1));

export function formatMonthLabel(key: string, locale: Locale = "ru"): string {
  const [y, m] = key.split("-").map(Number);
  const names = locale === "uz" ? MONTH_NAMES_UZ : MONTH_NAMES_RU;
  return `${names[(m - 1) % 12] ?? m} ${y}`;
}

/** Дата для отображения в Asia/Tashkent (без зависимости от TZ процесса). */
export function formatExpenseDate(date: Date): string {
  const p = localParts(date, ADMIN_TIMEZONE);
  return `${String(p.day).padStart(2, "0")}.${String(p.month).padStart(2, "0")}.${p.year}`;
}

export function formatAdminDateTime(date: Date): string {
  const p = localParts(date, ADMIN_TIMEZONE);
  return `${formatExpenseDate(date)}, ${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}
