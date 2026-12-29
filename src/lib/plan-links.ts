import { createHash, randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { prisma } from "./db";
import { AppError } from "./errors";
import { BILLING_ADMIN_ONLY_MESSAGE, DAY_MS, isPlatformAdmin, MAX_EXTENSION_MONTHS, nextPaidUntilAfterExtension } from "./billing";
import { clearAttempts, registerFailedAttempt, tooManyAttempts } from "./ratelimit";
import { sessionKey } from "./token";

/** Ссылки создаются только для тарифов start / business. */
export const LINK_PLANS = ["start", "business"] as const;
export type LinkPlanId = (typeof LINK_PLANS)[number];

export const PLAN_LINK_TTL_DAYS = 7;
export const LINK_CODE_BYTES = 32; // 32 байта → 43 символа base64url
const LINK_CODE_RE = /^[A-Za-z0-9_-]{43,86}$/;

const ATTEMPT_LIMIT = 8;
const ATTEMPT_WINDOW_MS = 10 * 60_000;
const MIN_RESPONSE_MS = 35; // выравнивание времени ответа, чтобы не отличать существующий код от несуществующего
const REVEAL_TTL_SECONDS = 5 * 60;

// Единые сообщения для всех состояний ссылки: нет оракула «существует ли такой код».
export const PLAN_LINK_INVALID_MESSAGE =
  "Ссылка недействительна: истекла, уже использована, отозвана или код указан неверно / " +
  "Havola yaroqsiz: muddati tugagan, allaqachon ishlatilgan, bekor qilingan yoki kod noto‘g‘ri kiritilgan";
export const PLAN_LINK_TOO_MANY_MESSAGE =
  "Слишком много попыток. Попробуйте через 10 минут / " +
  "Juda ko‘p urinish. 10 daqiqadan keyin qayta urinib ko‘ring";
export const PLAN_LINK_NOT_OWNER_MESSAGE =
  "Активировать тариф может только владелец компании / " +
  "Tarifni faqat kompaniya egasi faollashtira oladi";
export const PLAN_LINK_REVOKE_MISSING_MESSAGE =
  "Ссылка не найдена или уже недоступна / Havola topilmadi yoki allaqachon mavjud emas";
export const PLAN_LINK_MIGRATION_MISSING_MESSAGE =
  "Миграция ссылок ещё не применена в базе / Havola migratsiyasi bazada hali qo‘llanilmagan";

export type PlanLinkStatus = "pending" | "used" | "expired" | "revoked";

type LinkRow = {
  id: string;
  tokenHash: string;
  plan: string;
  months: number;
  amount: number;
  note: string | null;
  companyId: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  usedByCompanyId: string | null;
  revokedAt: Date | null;
  createdBy: string;
  createdAt: Date;
};

/** Публичные поля ссылки: tokenHash и код никогда не попадают наружу. */
export type PublicPlanLink = {
  id: string;
  plan: string;
  months: number;
  amount: number;
  note: string | null;
  companyId: string | null;
  companyName?: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  usedByCompanyId: string | null;
  usedByCompanyName?: string | null;
  revokedAt: Date | null;
  createdBy: string;
  createdAt: Date;
  status: PlanLinkStatus;
};

export function makeLinkCode(): string {
  return randomBytes(LINK_CODE_BYTES).toString("base64url");
}

export function hashLinkCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

function parseCode(raw: string): string | null {
  const code = String(raw ?? "").trim();
  return LINK_CODE_RE.test(code) ? code : null;
}

export function planLinkStatus(link: Pick<LinkRow, "usedAt" | "revokedAt" | "expiresAt">, now: Date = new Date()): PlanLinkStatus {
  if (link.revokedAt) return "revoked";
  if (link.usedAt) return "used";
  if (link.expiresAt.getTime() <= now.getTime()) return "expired";
  return "pending";
}

function toPublicLink(row: Omit<LinkRow, "tokenHash">, now: Date = new Date()): PublicPlanLink {
  return {
    id: row.id,
    plan: row.plan,
    months: row.months,
    amount: row.amount,
    note: row.note,
    companyId: row.companyId,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    usedByCompanyId: row.usedByCompanyId,
    revokedAt: row.revokedAt,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    status: planLinkStatus(row, now),
  };
}

function isMissingLinkTableError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "P2021" || code === "P2022";
}

function isUniqueError(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "P2002";
}

function isTransientLockError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return (
    e?.code === "P2034" ||
    /database is locked|SQLITE_BUSY|write conflict/i.test(String(e?.message ?? ""))
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Выравнивает время ответа при любом исходе: нет утечки времени по существованию кода. */
async function uniformLatency<T>(fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    return await fn();
  } finally {
    const wait = MIN_RESPONSE_MS - (Date.now() - started);
    if (wait > 0) await sleep(wait);
  }
}

function attemptKeys(ip: string, userId?: string): string[] {
  return [`plan-link:ip:${ip}`, ...(userId ? [`plan-link:user:${userId}`] : [])];
}

function tooManyActivationAttempts(ip: string, userId?: string): boolean {
  return attemptKeys(ip, userId).some((key) => tooManyAttempts(key, ATTEMPT_LIMIT, ATTEMPT_WINDOW_MS));
}

function registerActivationFailure(ip: string, userId?: string) {
  for (const key of attemptKeys(ip, userId)) {
    registerFailedAttempt(key, ATTEMPT_LIMIT, ATTEMPT_WINDOW_MS);
  }
}

export function clearActivationAttempts(ip: string, userId?: string) {
  for (const key of attemptKeys(ip, userId)) clearAttempts(key);
}

// Одноразовый показ созданного кода: подписанный httpOnly-cookie с привязкой к сессии админа.
// Код не попадает в URL, базу или логи сервера; cookie живёт 5 минут и работает на нескольких инстансах.
export const PLAN_LINK_REVEAL_COOKIE = "plan_link_reveal";

export async function setLinkRevealCookie(userId: string, code: string) {
  const jwt = await new SignJWT({ code, userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${REVEAL_TTL_SECONDS}s`)
    .sign(sessionKey());
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE !== "false"
    : process.env.NODE_ENV === "production";
  (await cookies()).set(PLAN_LINK_REVEAL_COOKIE, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: REVEAL_TTL_SECONDS,
  });
}

/** Удаляет cookie при первом обращении (даже для чужой сессии) и возвращает код только владельцу сессии. */
export async function consumeLinkRevealCookie(userId: string): Promise<string | null> {
  const jar = await cookies();
  const raw = jar.get(PLAN_LINK_REVEAL_COOKIE)?.value;
  jar.delete(PLAN_LINK_REVEAL_COOKIE);
  if (!raw) return null;
  try {
    const { payload } = await jwtVerify(raw, sessionKey());
    if (payload.userId !== userId || typeof payload.code !== "string") return null;
    return payload.code;
  } catch {
    return null;
  }
}

export type CreatePlanLinkInput = {
  actorUserId: string;
  plan: string;
  months: number;
  amount: number;
  note?: string | null;
  companyId?: string | null;
  now?: Date;
};

/** Создаёт одноразовую ссылку с сроком жизни 7 дней. Код возвращается один раз и не сохраняется. */
export async function createPlanLink(a: CreatePlanLinkInput): Promise<{ link: PublicPlanLink; code: string }> {
  if (!isPlatformAdmin(a.actorUserId)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);

  const plan = String(a.plan ?? "").trim();
  const companyId = String(a.companyId ?? "").trim() || null;
  const note = String(a.note ?? "").trim();

  if (!LINK_PLANS.includes(plan as LinkPlanId)) {
    throw new AppError("Для ссылки выберите тариф Start или Business / Havola uchun Start yoki Business tarifini tanlang");
  }
  if (!Number.isSafeInteger(a.months) || a.months < 1 || a.months > MAX_EXTENSION_MONTHS) {
    throw new AppError(`Число месяцев должно быть целым от 1 до ${MAX_EXTENSION_MONTHS} / Oy soni 1 dan ${MAX_EXTENSION_MONTHS} gacha bo‘lishi kerak`);
  }
  if (!Number.isSafeInteger(a.amount) || a.amount < 0) {
    throw new AppError("Сумма должна быть целым числом не меньше 0 / Summa 0 dan kichik bo‘lmagan butun son bo‘lishi kerak");
  }
  if (note.length > 500) {
    throw new AppError("Примечание слишком длинное (до 500 символов) / Izoh juda uzun (500 tagacha)");
  }

  const now = a.now && !Number.isNaN(a.now.getTime()) ? a.now : new Date();
  const expiresAt = new Date(now.getTime() + PLAN_LINK_TTL_DAYS * DAY_MS);
  const code = makeLinkCode();
  const tokenHash = hashLinkCode(code);

  try {
    if (companyId) {
      const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
      if (!company) throw new AppError("Компания не найдена / Kompaniya topilmadi");
    }
    const row = await prisma.planLink.create({
      data: {
        tokenHash,
        plan,
        months: a.months,
        amount: a.amount,
        note: note || null,
        companyId,
        expiresAt,
        createdBy: a.actorUserId,
        createdAt: now,
      },
    });
    return { link: toPublicLink(row, now), code };
  } catch (error) {
    if (isMissingLinkTableError(error)) throw new AppError(PLAN_LINK_MIGRATION_MISSING_MESSAGE);
    throw error;
  }
}

/** Список ссылок доступен только платформенному админу; без tokenHash и кода. */
export async function listPlanLinksForAdmin(actorUserId: string, limit = 100): Promise<PublicPlanLink[]> {
  if (!isPlatformAdmin(actorUserId)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
  const rows = await prisma.planLink
    .findMany({
      select: {
        id: true, plan: true, months: true, amount: true, note: true,
        companyId: true, expiresAt: true, usedAt: true, usedByCompanyId: true,
        revokedAt: true, createdBy: true, createdAt: true,
        company: { select: { name: true } },
        usedByCompany: { select: { name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
    })
    .catch((error) => {
      if (isMissingLinkTableError(error)) return [];
      throw error;
    });
  const now = new Date();
  return rows.map((r) => ({
    ...toPublicLink(r, now),
    companyName: r.company?.name ?? null,
    usedByCompanyName: r.usedByCompany?.name ?? null,
  }));
}

/** Отзыв неиспользованной ссылки (только платформенный админ). */
export async function revokePlanLink(actorUserId: string, linkId: string, now: Date = new Date()) {
  if (!isPlatformAdmin(actorUserId)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
  const id = String(linkId ?? "").trim();
  if (!id || id.length > 128) throw new AppError(PLAN_LINK_REVOKE_MISSING_MESSAGE);
  try {
    const res = await prisma.planLink.updateMany({
      where: { id, revokedAt: null, usedAt: null },
      data: { revokedAt: now },
    });
    if (res.count !== 1) throw new AppError(PLAN_LINK_REVOKE_MISSING_MESSAGE);
  } catch (error) {
    if (isMissingLinkTableError(error)) throw new AppError(PLAN_LINK_MIGRATION_MISSING_MESSAGE);
    throw error;
  }
}

/** Данные для страницы /activate/<код>: null при любом недействительном/недоступном коде. */
export async function getActivatablePlanLink(
  code: string,
  ctx: { userId: string; ip: string; companyId?: string; now?: Date },
): Promise<PublicPlanLink | null> {
  return uniformLatency(async () => {
    if (tooManyActivationAttempts(ctx.ip, ctx.userId)) {
      registerActivationFailure(ctx.ip, ctx.userId);
      return null;
    }
    const parsed = parseCode(code);
    if (!parsed) {
      registerActivationFailure(ctx.ip, ctx.userId);
      return null;
    }
    const now = ctx.now ?? new Date();
    try {
      const row = await prisma.planLink.findUnique({ where: { tokenHash: hashLinkCode(parsed) } });
      const wrongCompany = Boolean(ctx.companyId && row?.companyId && row.companyId !== ctx.companyId);
      if (!row || wrongCompany || planLinkStatus(row, now) !== "pending") {
        registerActivationFailure(ctx.ip, ctx.userId);
        return null;
      }
      clearActivationAttempts(ctx.ip, ctx.userId);
      return toPublicLink(row, now);
    } catch (error) {
      if (isMissingLinkTableError(error)) return null;
      throw error;
    }
  });
}

export type ActivatePlanLinkInput = {
  code: string;
  actorUserId: string;
  companyId: string;
  actorRole: string;
  ip: string;
  now?: Date;
};

/**
 * Активация в одной транзакции с атомарным захватом ссылки (updateMany по usedAt IS NULL).
 * Двойное нажатие и параллельные запросы: ровно одна активация и одна запись PlanPayment.
 */
export async function activatePlanLink(a: ActivatePlanLinkInput) {
  return uniformLatency(async () => {
    if (tooManyActivationAttempts(a.ip, a.actorUserId)) {
      registerActivationFailure(a.ip, a.actorUserId);
      throw new AppError(PLAN_LINK_TOO_MANY_MESSAGE);
    }
    // Роль проверяется до поиска кода: сообщение о роли не раскрывает, существует ли ссылка.
    if (a.actorRole !== "owner") {
      registerActivationFailure(a.ip, a.actorUserId);
      throw new AppError(PLAN_LINK_NOT_OWNER_MESSAGE);
    }
    const parsed = parseCode(a.code);
    if (!parsed) {
      registerActivationFailure(a.ip, a.actorUserId);
      throw new AppError(PLAN_LINK_INVALID_MESSAGE);
    }
    const tokenHash = hashLinkCode(parsed);
    const now = a.now && !Number.isNaN(a.now.getTime()) ? a.now : new Date();

    try {
      let result: Awaited<ReturnType<typeof claimAndActivate>> | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          result = await claimAndActivate({ tokenHash, companyId: a.companyId, actorUserId: a.actorUserId, now });
          break;
        } catch (error) {
          if (!isTransientLockError(error) || attempt === 2) throw error;
        }
      }
      if (!result) throw new AppError(PLAN_LINK_INVALID_MESSAGE);
      clearActivationAttempts(a.ip, a.actorUserId);
      return result;
    } catch (error) {
      registerActivationFailure(a.ip, a.actorUserId);
      if (isUniqueError(error) || isMissingLinkTableError(error) || isTransientLockError(error)) {
        throw new AppError(PLAN_LINK_INVALID_MESSAGE);
      }
      throw error;
    }
  });
}

async function claimAndActivate(input: {
  tokenHash: string;
  companyId: string;
  actorUserId: string;
  now: Date;
}) {
  return prisma.$transaction(async (tx) => {
    const link = await tx.planLink.findUnique({ where: { tokenHash: input.tokenHash } });
    // Одинаковое сообщение для несуществующего, просроченного, использованного, отозванного и чужого кода.
    if (!link || planLinkStatus(link, input.now) !== "pending") {
      throw new AppError(PLAN_LINK_INVALID_MESSAGE);
    }
    if (link.companyId && link.companyId !== input.companyId) {
      throw new AppError(PLAN_LINK_INVALID_MESSAGE);
    }
    const company = await tx.company.findUnique({ where: { id: input.companyId } });
    if (!company) throw new AppError(PLAN_LINK_INVALID_MESSAGE);

    // Атомарная блокировка: побеждает ровно один параллельный запрос.
    const claimed = await tx.planLink.updateMany({
      where: { id: link.id, usedAt: null, revokedAt: null, expiresAt: { gt: input.now } },
      data: { usedAt: input.now, usedByCompanyId: input.companyId },
    });
    if (claimed.count !== 1) throw new AppError(PLAN_LINK_INVALID_MESSAGE);

    const paidUntil = nextPaidUntilAfterExtension(company.paidUntil, link.months, input.now);
    const payment = await tx.planPayment.create({
      data: {
        companyId: input.companyId,
        plan: link.plan,
        months: link.months,
        amount: link.amount,
        method: "link",
        note: link.note,
        operationId: `plan-link:${link.id}`,
        createdBy: input.actorUserId,
        createdAt: input.now,
      },
    });
    await tx.company.update({
      where: { id: input.companyId },
      data: {
        plan: link.plan,
        paidUntil,
        ...(link.note !== null ? { billingNote: link.note } : {}),
      },
    });
    return { payment, paidUntil, previousPaidUntil: company.paidUntil, linkId: link.id };
  }, { maxWait: 10000, timeout: 30000 });
}
