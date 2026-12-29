import { prisma } from "./db";
import { AppError, BillingReadOnlyError, DuplicateOperationError } from "./errors";
import type { Locale } from "./i18n";

export const PLANS = ["trial", "start", "business", "pro"] as const;
export type PlanId = (typeof PLANS)[number];

export const PAYMENT_METHODS = ["cash", "transfer", "card", "other", "link"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DAY_MS = 24 * 60 * 60 * 1000;
export const EXPIRING_WINDOW_MS = 7 * DAY_MS;
export const TRIAL_DAYS = 14;
export const MAX_EXTENSION_MONTHS = 120;

export function trialPaidUntil(now: Date = new Date()): Date {
  return new Date(now.getTime() + TRIAL_DAYS * DAY_MS);
}

// Платформенный админ определяется списком userId в PLATFORM_ADMIN_IDS, а не ролью в компании.
export const PLATFORM_ADMIN_ENV = "PLATFORM_ADMIN_IDS";
export const BILLING_CONTACTS_ENV = "BILLING_CONTACTS";

export const BILLING_READONLY_MESSAGE =
  "Срок тарифа истёк. Доступны просмотр остатков, отчётов и экспорт; новые движения, возвраты, инвентаризации, резервы и заказы заблокированы. " +
  "Для продолжения работы продлите тариф. / Tarif muddati tugadi. Faqat qoldiqlar, hisobotlar va eksport ochiq; yangi harakatlar, qaytarishlar, " +
  "inventarizatsiya, rezerv va buyurtmalar bloklangan. Ishni davom ettirish uchun tarifni uzaytiring.";

export const BILLING_ADMIN_ONLY_MESSAGE =
  "Продление тарифа доступно только администратору платформы / Tarifni uzaytirish faqat platforma administratoriga mavjud";

export const BILLING_PAYMENTS_FORBIDDEN_MESSAGE =
  "Нет доступа к платежам другой компании / Boshqa kompaniya to‘lovlarini ko‘rish mumkin emas";

export type TariffState = "active" | "expiring" | "expired";

type PaidUntilInput = Date | string | null | undefined;

const asDate = (value: PaidUntilInput): Date | null => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** paidUntil = NULL → «active» и никаких ограничений. Просрочен только переданный paidUntil. */
export function tariffState(paidUntil: PaidUntilInput, now: Date = new Date()): TariffState {
  const end = asDate(paidUntil);
  if (!end) return "active";
  if (end.getTime() <= now.getTime()) return "expired";
  if (end.getTime() - now.getTime() <= EXPIRING_WINDOW_MS) return "expiring";
  return "active";
}

export function isPlanExpired(paidUntil: PaidUntilInput, now: Date = new Date()): boolean {
  return tariffState(paidUntil, now) === "expired";
}

export function isMissingBillingColumnError(error: unknown): boolean {
  const e = error as { code?: string; meta?: { column?: string }; message?: string } | null;
  if (e?.code !== "P2022") return false;
  const column = String(e?.meta?.column ?? "");
  const message = String(e?.message ?? "");
  return (
    column.includes("paidUntil") ||
    column.includes("plan") ||
    column.includes("billingNote") ||
    message.includes("paidUntil")
  );
}

/** Проверка на сервере перед любой складской записью. NULL paidUntil пропускает всегда. */
export async function assertBillingAllowsWrite(
  companyId: string,
  db: Pick<typeof prisma, "company"> = prisma,
  now: Date = new Date(),
): Promise<void> {
  try {
    const company = await db.company.findUnique({
      where: { id: companyId },
      select: { paidUntil: true },
    });
    if (!company) throw new AppError("Компания не найдена / Kompaniya topilmadi");
    if (isPlanExpired(company.paidUntil, now)) {
      throw new BillingReadOnlyError(BILLING_READONLY_MESSAGE);
    }
  } catch (error) {
    // Если код выкатили чуть раньше SQL-миграции, отсутствие колонки paidUntil = без ограничений.
    if (isMissingBillingColumnError(error)) return;
    throw error;
  }
}

export function platformAdminIds(env: NodeJS.ProcessEnv = process.env): string[] {
  return String(env[PLATFORM_ADMIN_ENV] ?? "")
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function isPlatformAdmin(userId: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!userId) return false;
  return platformAdminIds(env).includes(userId);
}

function isMissingBillingTableError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "P2021" || code === "P2022";
}

/** Сдвиг даты в UTC на целое число календарных месяцев с ограничением дня концом месяца (31.01 + 1 мес → 28/29.02). */
export function addMonthsClamped(base: Date, months: number): Date {
  const result = new Date(base.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export function nextPaidUntilAfterExtension(
  currentPaidUntil: PaidUntilInput,
  months: number,
  now: Date = new Date(),
): Date {
  const current = asDate(currentPaidUntil);
  const base = current && current.getTime() > now.getTime() ? current : now;
  return addMonthsClamped(base, months);
}

export type ExtendPlanInput = {
  actorUserId: string;
  companyId: string;
  plan: string;
  months: number;
  amount: number;
  method: string;
  note?: string | null;
  operationId?: string | null;
  now?: Date;
};

function normalizeOperationId(value?: string | null): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return null;
  if (v.length > 128) throw new AppError("Некорректный ключ операции / Operatsiya kaliti noto‘g‘ri");
  return v;
}

function validateExtendInput(a: ExtendPlanInput) {
  const companyId = String(a.companyId ?? "").trim();
  const plan = String(a.plan ?? "").trim();
  const method = String(a.method ?? "").trim();
  const note = String(a.note ?? "").trim();

  if (!companyId) throw new AppError("Выберите компанию / Kompaniyani tanlang");
  if (!PLANS.includes(plan as PlanId)) {
    throw new AppError("Неизвестный тариф / Noma’lum tarif");
  }
  if (!Number.isSafeInteger(a.months) || a.months < 1 || a.months > MAX_EXTENSION_MONTHS) {
    throw new AppError(`Число месяцев должно быть целым от 1 до ${MAX_EXTENSION_MONTHS} / Oy soni 1 dan ${MAX_EXTENSION_MONTHS} gacha bo‘lishi kerak`);
  }
  if (!Number.isSafeInteger(a.amount) || a.amount < 0) {
    throw new AppError("Сумма должна быть целым числом не меньше 0 / Summa 0 dan kichik bo‘lmagan butun son bo‘lishi kerak");
  }
  if (!method || method.length > 40) {
    throw new AppError("Укажите способ оплаты / To‘lov usulini ko‘rsating");
  }
  if (note.length > 500) {
    throw new AppError("Примечание слишком длинное (до 500 символов) / Izoh juda uzun (500 tagacha)");
  }

  return { companyId, plan: plan as PlanId, method, note: note || null };
}

function samePayment(
  input: { plan: string; months: number; amount: number; method: string; note?: string | null },
  existing: { plan: string; months: number; amount: number; method: string; note: string | null },
) {
  return (
    input.plan === existing.plan &&
    input.months === existing.months &&
    input.amount === existing.amount &&
    input.method === existing.method &&
    (input.note || null) === (existing.note || null)
  );
}

function isUniqueError(error: unknown) {
  return Boolean(error && typeof error === "object" && (error as { code?: string }).code === "P2002");
}

/**
 * Ручное продление тарифа (только для платформенного админа из PLATFORM_ADMIN_IDS).
 * Создаёт append-only запись в PlanPayment и сдвигает paidUntil:
 *  - если срок ещё не прошёл — от текущей даты окончания;
 *  - иначе (NULL или прошедшая дата) — от сегодняшней даты (now).
 * Повтор/double-click с тем же operationId не создаёт вторую запись (DuplicateOperationError, как в #46).
 */
export async function extendPlanManually(a: ExtendPlanInput) {
  if (!isPlatformAdmin(a.actorUserId)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);

  const clean = validateExtendInput(a);
  const operationId = normalizeOperationId(a.operationId);
  const now = a.now && !Number.isNaN(a.now.getTime()) ? a.now : new Date();
  const payload = {
    plan: clean.plan,
    months: a.months,
    amount: a.amount,
    method: clean.method,
    note: clean.note,
  };

  try {
    return await prisma.$transaction(async (tx) => {
      if (operationId) {
        const existing = await tx.planPayment.findUnique({
          where: { companyId_operationId: { companyId: clean.companyId, operationId } },
        });
        if (existing) {
          if (!samePayment(payload, existing)) {
            throw new AppError("Ключ операции уже использован для другого платежа / Kalit boshqa to‘lov uchun ishlatilgan");
          }
          throw new DuplicateOperationError();
        }
      }

      const company = await tx.company.findUnique({ where: { id: clean.companyId } });
      if (!company) throw new AppError("Компания не найдена / Kompaniya topilmadi");

      const paidUntil = nextPaidUntilAfterExtension(company.paidUntil, a.months, now);
      const payment = await tx.planPayment.create({
        data: {
          companyId: clean.companyId,
          ...payload,
          operationId,
          createdBy: a.actorUserId,
          createdAt: now,
        },
      });
      await tx.company.update({
        where: { id: clean.companyId },
        data: {
          plan: clean.plan,
          paidUntil,
          ...(clean.note !== null ? { billingNote: clean.note } : {}),
        },
      });

      return { payment, paidUntil, previousPaidUntil: company.paidUntil };
    }, { timeout: 30000 });
  } catch (error) {
    // Гонка двух запросов: побеждает unique(companyId, operationId), второй платёж не создаётся.
    if (operationId && isUniqueError(error)) {
      const existing = await prisma.planPayment.findUnique({
        where: { companyId_operationId: { companyId: clean.companyId, operationId } },
      });
      if (existing) {
        if (samePayment(payload, existing)) throw new DuplicateOperationError();
        throw new AppError("Ключ операции уже использован для другого платежа / Kalit boshqa to‘lov uchun ishlatilgan");
      }
    }
    if (isMissingBillingTableError(error)) {
      throw new AppError("Миграция тарифов ещё не применена в базе / Tarif migratsiyasi bazada hali qo‘llanilmagan");
    }
    throw error;
  }
}

export async function listCompanyPlanPayments(companyId: string, limit = 50) {
  try {
    return await prisma.planPayment.findMany({
      where: { companyId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
    });
  } catch (error) {
    if (isMissingBillingTableError(error)) return [];
    throw error;
  }
}

/**
 * Видимость платежей: компания видит только свои платежи (companyId берётся из сессии).
 * Платежи другой компании доступны только платформенному админу.
 */
export async function listVisiblePlanPayments(
  actor: { id: string; companyId: string },
  targetCompanyId?: string,
) {
  const target = String(targetCompanyId ?? "").trim() || actor.companyId;
  if (target !== actor.companyId && !isPlatformAdmin(actor.id)) {
    throw new AppError(BILLING_PAYMENTS_FORBIDDEN_MESSAGE);
  }
  return listCompanyPlanPayments(target);
}

export type BillingAdminCompany = {
  id: string;
  name: string;
  plan: string;
  paidUntil: Date | null;
};

/** Список компаний для формы ручного продления: только для PLATFORM_ADMIN_IDS. */
export async function listCompaniesForBillingAdmin(
  actorUserId: string,
  limit = 500,
): Promise<BillingAdminCompany[]> {
  if (!isPlatformAdmin(actorUserId)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
  try {
    return await prisma.company.findMany({
      select: { id: true, name: true, plan: true, paidUntil: true },
      orderBy: { name: "asc" },
      take: limit,
    });
  } catch (error) {
    // До применения SQL-миграции колонок ещё нет — показываем список без тарифа/срока.
    if (isMissingBillingTableError(error)) {
      const rows = await prisma.company.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: limit,
      });
      return rows.map((r) => ({ ...r, plan: "trial", paidUntil: null }));
    }
    throw error;
  }
}

const PLAN_LABELS: Record<Locale, Record<PlanId, string>> = {
  ru: { trial: "Пробный", start: "Start", business: "Business", pro: "Pro" },
  uz: { trial: "Sinov", start: "Start", business: "Business", pro: "Pro" },
};

const METHOD_LABELS: Record<Locale, Record<PaymentMethod, string>> = {
  ru: { cash: "Наличные", transfer: "Банковский перевод", card: "Карта", other: "Другое", link: "Ссылка" },
  uz: { cash: "Naqd", transfer: "Bank o‘tkazmasi", card: "Karta", other: "Boshqa", link: "Havola" },
};

export function planLabel(plan: string, locale: Locale = "ru"): string {
  const key = (PLANS as readonly string[]).includes(plan) ? (plan as PlanId) : null;
  return key ? PLAN_LABELS[locale][key] : plan || PLAN_LABELS[locale].trial;
}

export function methodLabel(method: string, locale: Locale = "ru"): string {
  const key = (PAYMENT_METHODS as readonly string[]).includes(method) ? (method as PaymentMethod) : null;
  return key ? METHOD_LABELS[locale][key] : method;
}
