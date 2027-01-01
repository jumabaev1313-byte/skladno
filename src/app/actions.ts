"use server";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { setSession, clearSession, need } from "@/lib/session";
import { addMovement, applyInventory, cancelMovement, AppError, DuplicateOperationError } from "@/lib/movements";
import { deleteReservation, releaseOrderReservations, upsertOrderItem, upsertReservation } from "@/lib/reservations";
import { returnMovement } from "@/lib/returns";
import { addMovementInUnit } from "@/lib/units";
import { startOfLocalDay } from "@/lib/time";
import { isBarcodeConflict, normalizeBarcode } from "@/lib/products";
import { parseForecastSettings } from "@/lib/settings";
import { phoneKey, phoneVariants, normalizePhone } from "@/lib/phone";
import { nextOrderNumber, orderNumberTaken } from "@/lib/orders";
import { notifyLowStockAfterMove } from "@/lib/alerts";
import { tooManyAttempts, registerFailedAttempt, clearAttempts } from "@/lib/ratelimit";
import { createBindCode } from "@/lib/telegram-links";
import { consumeLoginToken, safeRedirect } from "@/lib/login-tokens";
import { getClientIp } from "@/lib/request-ip";
import { getLocale } from "@/lib/locale";
import {
  activatePlanLink,
  createPlanLink,
  revokePlanLink,
} from "@/lib/plan-links";
import {
  assertBillingAllowsWrite,
  BILLING_ADMIN_ONLY_MESSAGE,
  extendPlanManually,
  isPlatformAdmin,
  trialPaidUntil,
} from "@/lib/billing";
import { logAdminAction } from "@/lib/admin-guard";
import { createExpense } from "@/lib/admin-actions";
import { localDateToUtc } from "@/lib/admin-metrics";

const t = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** Единица по умолчанию, если форма её не передала (совпадает с подписью в словаре). */
const defaultUnit = async () => ((await getLocale()) === "uz" ? "dona" : "шт.");

const safeBack = (value: string, fallback: string) =>
  value.startsWith("/") && !value.startsWith("//") && !/[\\\r\n]/.test(value) ? value : fallback;

// `back` может уже содержать query (например, /new?type=in).
function withQuery(base: string, key: string, value: string) {
  return `${base}${base.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}

async function run(back: string, fn: () => Promise<unknown>, next?: string): Promise<never> {
  let err = "";
  let dup = "";
  try {
    await fn();
  } catch (e) {
    if (e instanceof DuplicateOperationError) dup = e.message;
    else if (e instanceof AppError) err = e.message;
    else throw e;
  }
  if (dup) redirect(withQuery(back, "dup", dup));
  redirect(err ? withQuery(back, "e", err) : (next ?? withQuery(back, "ok", "1")));
}

function safeOperationId(value: string) {
  const v = value.trim();
  if (!v) return null;
  if (v.length > 128) throw new AppError("Некорректный ключ операции / Operatsiya kaliti noto‘g‘ri");
  return v;
}

const allow = (role: string, roles: string[]) => {
  if (!roles.includes(role)) throw new AppError("Нет доступа к этому действию");
};

// Гостевой демо-доступ: можно смотреть, но не менять данные.
const denyDemo = (role: string) => {
  if (role === "viewer") throw new AppError("Демо-режим: изменения недоступны");
};

const asInt = (value: string, fallback: number) => {
  const n = Number(value || fallback);
  return Number.isSafeInteger(n) ? n : NaN;
};

// Деньги принимаем как «1 500 000», «1500000 сум» и т. п. — оставляем только цифры.
const asMoney = (value: string) => {
  const digits = value.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : NaN;
};

// №2: «упаковка=10», «метр:2», «хлыст=6». Дробный коэффициент не округляется.
function parseUnitConversions(raw: string) {
  const lines = raw.split(/[\n;,]+/).map((x) => x.trim()).filter(Boolean);
  const seen = new Set<string>();
  return lines.map((line) => {
    const m = line.match(/^(.+?)\s*[=:]\s*(\d+)$/u);
    if (!m) {
      throw new AppError(`Неверный формат коэффициента: «${line}». Пример: упаковка=10 / ${line} uchun koeffitsiyent formati noto'g'ri`);
    }
    const unit = m[1].trim();
    const factor = Number(m[2]);
    if (!unit) throw new AppError("Укажите единицу для коэффициента / Koeffitsiyent uchun birlikni ko'rsating");
    if (!Number.isSafeInteger(factor) || factor <= 0) {
      throw new AppError("Коэффициент должен быть целым числом больше нуля / Koeffitsiyent butun son bo'lishi kerak");
    }
    const key = unit.toLocaleLowerCase();
    if (seen.has(key)) throw new AppError(`Единица «${unit}» указана дважды / ${unit} ikki marta kiritilgan`);
    seen.add(key);
    return { unit, factor };
  });
}

export async function registerAction(f: FormData) {
  return run("/register", async () => {
    const company = t(f, "company"), name = t(f, "name"), phoneRaw = t(f, "phone"), pw = t(f, "password");
    if (!company || !name || !phoneRaw || pw.length < 6)
      throw new AppError("Заполните все поля. Пароль не короче 6 символов");
    if (phoneKey(phoneRaw).length < 9) throw new AppError("Проверьте номер телефона");
    const phone = normalizePhone(phoneRaw);
    if (await prisma.user.findFirst({ where: { phone: { in: phoneVariants(phone) } } }))
      throw new AppError("Этот телефон уже зарегистрирован");
    const c = await prisma.company.create({
      data: {
        name: company,
        plan: "trial",
        paidUntil: trialPaidUntil(),
        users: { create: { name, phone, passwordHash: await bcrypt.hash(pw, 10), role: "owner" } },
      },
      include: { users: true },
    });
    const u = c.users[0];
    await setSession({ id: u.id, companyId: c.id, role: u.role, name: u.name });
  }, "/dashboard");
}

export async function loginAction(f: FormData) {
  const phoneRaw = t(f, "phone");
  const key = phoneKey(phoneRaw);
  // Возврат на /activate/<код> после входа (только локальные пути).
  const next = safeBack(t(f, "next"), "/dashboard");
  const loginBack = next === "/dashboard" ? "/login" : withQuery("/login", "next", next);
  if (tooManyAttempts(key)) {
    redirect(withQuery(loginBack, "e", "Слишком много попыток. Попробуйте через 10 минут"));
  }
  return run(loginBack, async () => {
    const user = await prisma.user.findFirst({ where: { phone: { in: phoneVariants(phoneRaw) } } });
    const valid = user?.passwordHash ? await bcrypt.compare(t(f, "password"), user.passwordHash) : false;
    if (!user || !valid) {
      registerFailedAttempt(key);
      throw new AppError("Неверный телефон или пароль");
    }
    clearAttempts(key);
    await setSession({ id: user.id, companyId: user.companyId, role: user.role, name: user.name });
  }, next);
}

export type CreatePlanLinkActionState = { code: string | null; error: string | null };

// Создание одноразовой ссылки активации: только PLATFORM_ADMIN_IDS.
// Код возвращается только в состоянии действия (без URL/логов/БД) и показывается один раз в клиентском компоненте.
export async function createPlanLinkAction(
  _prev: CreatePlanLinkActionState,
  f: FormData,
): Promise<CreatePlanLinkActionState> {
  try {
    const u = await need();
    denyDemo(u.role);
    if (!isPlatformAdmin(u.id)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
    const { code, link } = await createPlanLink({
      actorUserId: u.id,
      plan: t(f, "plan"),
      months: asInt(t(f, "months"), NaN),
      amount: asMoney(t(f, "amount")),
      note: t(f, "note") || null,
      companyId: t(f, "companyId") || null,
    });
    logAdminAction({ actorUserId: u.id, action: "plan_link.create", target: link.id, meta: { plan: link.plan, months: link.months } });
    return { code, error: null };
  } catch (e) {
    if (e instanceof AppError) return { code: null, error: e.message };
    throw e;
  }
}

export async function revokePlanLinkAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/admin/links");
  return run(back, async () => {
    denyDemo(u.role);
    if (!isPlatformAdmin(u.id)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
    const linkId = t(f, "linkId");
    await revokePlanLink(u.id, linkId);
    logAdminAction({ actorUserId: u.id, action: "plan_link.revoke", target: linkId });
  }, withQuery(back, "ok", "Ссылка отозвана / Havola bekor qilindi"));
}

export async function activatePlanLinkAction(f: FormData) {
  const u = await need();
  const rawCode = t(f, "code");
  const ip = await getClientIp();
  const back = rawCode ? `/activate/${encodeURIComponent(rawCode)}` : "/tariff";
  return run(back, async () => {
    await activatePlanLink({
      code: rawCode,
      actorUserId: u.id,
      companyId: u.companyId,
      actorRole: u.role,
      ip,
    });
  }, withQuery("/tariff", "ok", "Тариф активирован / Tarif faollashtirildi"));
}

export async function logoutAction() {
  await clearSession();
  redirect("/");
}

// Вход в общую демо-компанию. Роль viewer даёт доступ только на просмотр.
export async function demoLoginAction() {
  const phone = process.env.DEMO_PHONE || "+998900000000";
  const user = await prisma.user.findFirst({
    where: { phone: { in: phoneVariants(phone) } },
    select: { id: true, companyId: true, name: true },
  });
  if (!user) redirect(`/login?e=${encodeURIComponent("Демо-компания недоступна. Попробуйте регистрацию")}`);
  await setSession({ id: user.id, companyId: user.companyId, role: "viewer", name: user.name });
  redirect("/dashboard");
}

async function move(type: "IN" | "OUT", f: FormData) {
  const u = await need();
  const back = type === "IN" ? "/new?type=in" : "/new?type=out";
  return run(back, async () => {
    allow(u.role, type === "IN" ? ["owner", "warehouse"] : ["owner", "warehouse", "production", "manager"]);
    const productId = t(f, "productId");
    const quantity = Number(t(f, "quantity"));
    const unit = t(f, "unit") || (await defaultUnit());
    const orderId = t(f, "orderId") || null;
    const reason = t(f, "reason");
    const note = t(f, "note");
    const finalNote = type === "OUT" && !orderId && reason ? `${reason}${note ? ` — ${note}` : ""}` : note || null;
    const operationId = safeOperationId(t(f, "operationId"));
    const amount = await addMovementInUnit({
      companyId: u.companyId,
      userId: u.id,
      productId,
      type,
      quantity,
      unit,
      orderId,
      note: finalNote,
      operationId,
    });
    await notifyLowStockAfterMove({ companyId: u.companyId, productId, type, quantity: amount.quantity, actorId: u.id });
  }, `${back}&ok=${encodeURIComponent(type === "IN" ? "Приход записан / Kirim saqlandi" : "Расход записан / Chiqim saqlandi")}`);
}

export async function receiptAction(f: FormData) {
  return move("IN", f);
}
export async function issueAction(f: FormData) {
  return move("OUT", f);
}

// Инвентаризация: фактические остатки приходят списком, расхождение считает сервер.
export async function applyInventoryAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/inventory");
  return run(back, async () => {
    allow(u.role, ["owner"]);
    denyDemo(u.role);
    let raw: unknown;
    try {
      raw = JSON.parse(t(f, "items") || "[]");
    } catch {
      throw new AppError("Некорректный список товаров инвентаризации / Inventarizatsiya ro'yxati noto'g'ri");
    }
    const items = Array.isArray(raw)
      ? raw.map((row) => ({
          productId: String((row as { productId?: unknown })?.productId ?? ""),
          actualQty: Number((row as { actualQty?: unknown })?.actualQty),
        }))
      : [];
    const operationId = safeOperationId(t(f, "operationId"));
    const startedAtRaw = t(f, "startedAt");
    const startedAt = startedAtRaw ? new Date(startedAtRaw) : null;
    await applyInventory({
      companyId: u.companyId,
      userId: u.id,
      actorRole: u.role,
      startedAt,
      note: t(f, "note") || null,
      items,
      operationId,
    });
  }, `${back}?ok=${encodeURIComponent("Инвентаризация проведена / Inventarizatsiya o'tkazildi")}`);
}

// Отмена движения: встречная запись и пересчёт остатка в одной транзакции.
export async function cancelMovementAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/movements");
  return run(back, async () => {
    allow(u.role, ["owner", "warehouse", "manager", "production"]);
    denyDemo(u.role);
    const { startOfLocalDay } = await import("@/lib/time");
    const todayStart = startOfLocalDay(new Date());
    await cancelMovement({
      companyId: u.companyId,
      userId: u.id,
      userRole: u.role,
      movementId: t(f, "movementId"),
      todayStart,
    });
  }, `${back}?ok=${encodeURIComponent("Движение отменено / Harakat bekor qilindi")}`);
}

export async function returnMovementAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/movements");
  return run(back, async () => {
    allow(u.role, ["owner", "warehouse", "manager", "production"]);
    denyDemo(u.role);
    const quantity = Number(t(f, "quantity"));
    const reason = t(f, "reason");
    const note = t(f, "note") || null;
    const movementId = t(f, "movementId") || null;
    const orderId = t(f, "orderId") || null;
    const productId = t(f, "productId") || null;
    const operationId = safeOperationId(t(f, "operationId"));
    await returnMovement({
      companyId: u.companyId,
      userId: u.id,
      userRole: u.role,
      todayStart: startOfLocalDay(new Date()),
      movementId,
      orderId,
      productId,
      quantity,
      reason,
      note,
      operationId,
    });
  }, `${back}?ok=${encodeURIComponent("Возврат оформлен / Qaytarish qayd etildi")}`);
}

export async function upsertReservationAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/orders");
  return run(back, async () => {
    allow(u.role, ["owner", "manager"]);
    denyDemo(u.role);
    await upsertReservation({
      companyId: u.companyId,
      orderId: t(f, "orderId"),
      productId: t(f, "productId"),
      quantity: asInt(t(f, "quantity"), NaN),
      orderItemId: t(f, "orderItemId") || null,
    });
  }, `${back}?ok=${encodeURIComponent("Резерв сохранён / Rezerv saqlandi")}`);
}

// Позиция заказа и резерв сохраняются одной серверной операцией: нельзя
// зарезервировать больше свободного остатка (проверка в upsertReservation).
export async function upsertOrderItemWithReservationAction(f: FormData) {
  const u = await need();
  const orderId = t(f, "orderId");
  const back = safeBack(t(f, "back"), `/orders/${orderId}`);
  return run(back, async () => {
    allow(u.role, ["owner", "manager"]);
    denyDemo(u.role);
    const productId = t(f, "productId");
    const quantity = asInt(t(f, "quantity"), NaN);
    const reserveRaw = t(f, "reserveQuantity");
    const reserveQuantity = reserveRaw ? asInt(reserveRaw, NaN) : quantity;
    const item = await upsertOrderItem({ companyId: u.companyId, orderId, productId, quantity });
    await upsertReservation({
      companyId: u.companyId,
      orderId,
      productId,
      quantity: reserveQuantity,
      orderItemId: item.id,
    });
  }, `${back}?ok=${encodeURIComponent("Позиция и резерв сохранены / Pozitsiya va rezerv saqlandi")}`);
}

export async function deleteReservationAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/orders");
  return run(back, async () => {
    allow(u.role, ["owner", "manager"]);
    denyDemo(u.role);
    await deleteReservation({ companyId: u.companyId, reservationId: t(f, "id") });
  }, `${back}?ok=${encodeURIComponent("Резерв снят")}`);
}

export async function addProductAction(f: FormData) {
  const u = await need();
  return run("/products", async () => {
    allow(u.role, ["owner", "warehouse"]);
    const name = t(f, "name"), min = asInt(t(f, "minStock") || "0", 0);
    if (!name || !Number.isFinite(min) || min < 0)
      throw new AppError("Укажите название и минимальный остаток (целое число, не меньше 0)");
    const unit = t(f, "unit") || (await defaultUnit());
    const baseUnit = t(f, "baseUnit") || unit;
    const conversions = parseUnitConversions(t(f, "unitConversions"));
    if (conversions.some((c) => c.unit.toLocaleLowerCase() === baseUnit.toLocaleLowerCase())) {
      throw new AppError("Базовая единица уже имеет коэффициент 1 / Asosiy birlik uchun koeffitsiyent 1");
    }
    const code = t(f, "code") || null;
    const barcode = normalizeBarcode(t(f, "barcode"));
    const category = t(f, "category") || null;
    const initial = asInt(t(f, "initial") || "0", 0);
    if (!Number.isFinite(initial) || initial < 0) throw new AppError("Начальный остаток — целое число, не меньше 0");
    const target = asInt(t(f, "targetStock") || "0", 0);
    if (!Number.isFinite(target) || target < 0) throw new AppError("Целевой запас — целое число, не меньше 0");
    const purchasePrice = asMoney(t(f, "purchasePrice")), salePrice = asMoney(t(f, "salePrice"));
    if (!Number.isFinite(purchasePrice) || !Number.isFinite(salePrice))
      throw new AppError("Цены должны быть целыми числами в сумах");
    let p;
    try {
      p = await prisma.product.create({
        data: {
          companyId: u.companyId, name, code, barcode, category, unit, baseUnit, minStock: min,
          targetStock: target > 0 ? target : null,
          purchasePrice: purchasePrice > 0 ? purchasePrice : null,
          salePrice: salePrice > 0 ? salePrice : null,
          unitConversions: conversions.length
            ? { create: conversions.map((c) => ({ companyId: u.companyId, unit: c.unit, factor: c.factor })) }
            : undefined,
        },
      });
    } catch (e) {
      if (isBarcodeConflict(e)) throw new AppError("Товар с таким штрихкодом уже есть в этой компании");
      throw e;
    }
    if (initial > 0) {
      await addMovement({ companyId: u.companyId, userId: u.id, productId: p.id, type: "IN", quantity: initial, note: "Начальный остаток" });
    }
  }, "/products?ok=" + encodeURIComponent("Товар добавлен"));
}

export async function updateProductAction(f: FormData) {
  const u = await need();
  const id = t(f, "id");
  const back = id ? `/products/${id}` : "/products";
  return run(back, async () => {
    allow(u.role, ["owner", "warehouse"]);
    const name = t(f, "name");
    const min = asInt(t(f, "minStock") || "0", 0);
    if (!name || !Number.isFinite(min) || min < 0)
      throw new AppError("Укажите название и минимальный остаток (целое число, не меньше 0)");
    const unit = t(f, "unit") || (await defaultUnit());
    const baseUnit = t(f, "baseUnit") || unit;
    const conversions = parseUnitConversions(t(f, "unitConversions"));
    if (conversions.some((c) => c.unit.toLocaleLowerCase() === baseUnit.toLocaleLowerCase())) {
      throw new AppError("Базовая единица уже имеет коэффициент 1 / Asosiy birlik uchun koeffitsiyent 1");
    }
    const barcode = normalizeBarcode(t(f, "barcode"));
    const target = asInt(t(f, "targetStock") || "0", 0);
    if (!Number.isFinite(target) || target < 0) throw new AppError("Целевой запас — целое число, не меньше 0");
    const purchasePrice = asMoney(t(f, "purchasePrice")), salePrice = asMoney(t(f, "salePrice"));
    if (!Number.isFinite(purchasePrice) || !Number.isFinite(salePrice))
      throw new AppError("Цены должны быть целыми числами в сумах");
    let r;
    try {
      r = await prisma.product.updateMany({
        where: { id, companyId: u.companyId },
        data: {
          name, code: t(f, "code") || null, barcode, category: t(f, "category") || null, unit, baseUnit, minStock: min,
          targetStock: target > 0 ? target : null,
          purchasePrice: purchasePrice > 0 ? purchasePrice : null,
          salePrice: salePrice > 0 ? salePrice : null,
        },
      });
    } catch (e) {
      if (isBarcodeConflict(e)) throw new AppError("Товар с таким штрихкодом уже есть в этой компании");
      throw e;
    }
    if (r.count !== 1) throw new AppError("Товар не найден");
    await prisma.$transaction(async (tx) => {
      await tx.unitConversion.deleteMany({ where: { companyId: u.companyId, productId: id } });
      if (conversions.length) {
        await tx.unitConversion.createMany({
          data: conversions.map((c) => ({ companyId: u.companyId, productId: id, unit: c.unit, factor: c.factor })),
        });
      }
    }, { timeout: 30000 });
  }, `${back}?ok=${encodeURIComponent("Товар обновлён")}`);
}

export async function archiveProductAction(f: FormData) {
  const u = await need();
  const id = t(f, "id");
  const archive = t(f, "archive") === "1";
  const back = id ? `/products/${id}` : "/products";
  return run(back, async () => {
    allow(u.role, ["owner", "warehouse"]);
    const r = await prisma.product.updateMany({
      where: { id, companyId: u.companyId },
      data: { isArchived: archive },
    });
    if (r.count !== 1) throw new AppError("Товар не найден");
  }, `${back}?ok=${encodeURIComponent(archive ? "Товар перенесён в архив" : "Товар возвращён в работу")}`);
}

export async function addOrderAction(f: FormData) {
  const u = await need();
  return run("/orders", async () => {
    allow(u.role, ["owner", "manager"]);
    await assertBillingAllowsWrite(u.companyId);
    const client = t(f, "clientName");
    if (!client) throw new AppError("Укажите имя клиента");
    const number = t(f, "number") || (await nextOrderNumber(u.companyId));
    if (await orderNumberTaken(u.companyId, number))
      throw new AppError("Заказ с таким номером уже есть");
    const due = t(f, "dueDate");
    await prisma.order.create({
      data: {
        companyId: u.companyId,
        number,
        clientName: client,
        dueDate: due ? new Date(`${due}T12:00:00`) : null,
      },
    });
  }, "/orders?ok=" + encodeURIComponent("Заказ создан"));
}

export async function updateOrderAction(f: FormData) {
  const u = await need();
  const id = t(f, "orderId");
  const back = id ? `/orders/${id}` : "/orders";
  return run(back, async () => {
    allow(u.role, ["owner", "manager"]);
    await assertBillingAllowsWrite(u.companyId);
    const number = t(f, "number");
    const client = t(f, "clientName");
    if (!number || !client) throw new AppError("Укажите номер заказа и клиента");
    if (await orderNumberTaken(u.companyId, number, id))
      throw new AppError("Заказ с таким номером уже есть");
    const due = t(f, "dueDate");
    const r = await prisma.order.updateMany({
      where: { id, companyId: u.companyId },
      data: { number, clientName: client, dueDate: due ? new Date(`${due}T12:00:00`) : null },
    });
    if (r.count !== 1) throw new AppError("Заказ не найден");
  }, `${back}?ok=${encodeURIComponent("Заказ обновлён")}`);
}

export async function inviteAction(f: FormData) {
  const u = await need();
  return run("/staff", async () => {
    allow(u.role, ["owner"]);
    const name = t(f, "name"), role = t(f, "role");
    if (!name || !["warehouse", "manager", "production"].includes(role))
      throw new AppError("Укажите имя и роль");
    await prisma.invitation.create({
      data: { companyId: u.companyId, name, role, code: randomBytes(4).toString("hex"), expiresAt: new Date(Date.now() + 3 * 864e5) },
    });
  }, "/staff?ok=" + encodeURIComponent("Приглашение создано"));
}

export async function deleteInviteAction(f: FormData) {
  const u = await need();
  return run("/staff", async () => {
    allow(u.role, ["owner"]);
    const id = t(f, "id");
    await prisma.invitation.deleteMany({ where: { id, companyId: u.companyId, usedAt: null } });
  }, "/staff?ok=" + encodeURIComponent("Приглашение отменено"));
}

const ORDER_STATUSES = ["in_work", "ready", "shipped", "cancelled"] as const;

export async function setOrderStatusAction(f: FormData) {
  const u = await need();
  const id = t(f, "orderId");
  return run(`/orders/${id}`, async () => {
    allow(u.role, ["owner", "manager"]);
    await assertBillingAllowsWrite(u.companyId);
    const status = t(f, "status");
    if (!ORDER_STATUSES.includes(status as (typeof ORDER_STATUSES)[number])) throw new AppError("Некорректный статус / Noto'g'ri status");
    const r = await prisma.order.updateMany({ where: { id, companyId: u.companyId }, data: { status } });
    if (r.count !== 1) throw new AppError("Заказ не найден / Buyurtma topilmadi");
    if (status === "cancelled") {
      await releaseOrderReservations({ companyId: u.companyId, orderId: id });
    }
  }, `/orders/${id}?ok=${encodeURIComponent("Статус обновлён / Status yangilandi")}`);
}

export async function updateCompanyAction(f: FormData) {
  const u = await need();
  return run("/settings", async () => {
    allow(u.role, ["owner"]);
    const name = t(f, "company");
    if (!name) throw new AppError("Название компании не может быть пустым");
    await prisma.company.update({ where: { id: u.companyId }, data: { name } });
  }, "/settings?ok=" + encodeURIComponent("Название обновлено"));
}

export async function updateProfileAction(f: FormData) {
  const u = await need();
  denyDemo(u.role);
  return run("/settings", async () => {
    const name = t(f, "name");
    const phoneRaw = t(f, "phone");
    if (!name || !phoneRaw) throw new AppError("Укажите имя и телефон");
    if (phoneKey(phoneRaw).length < 9) throw new AppError("Проверьте номер телефона");
    const phone = normalizePhone(phoneRaw);
    const clash = await prisma.user.findFirst({
      where: { phone: { in: phoneVariants(phone) }, NOT: { id: u.id } },
      select: { id: true },
    });
    if (clash) throw new AppError("Этот телефон уже занят другим сотрудником");
    await prisma.user.update({ where: { id: u.id }, data: { name, phone } });
    await setSession({ ...u, name });
  }, "/settings?ok=" + encodeURIComponent("Профиль обновлён"));
}

export async function changePasswordAction(f: FormData) {
  const u = await need();
  denyDemo(u.role);
  return run("/settings", async () => {
    const current = t(f, "current");
    const next = t(f, "next");
    const repeat = t(f, "repeat");
    if (next.length < 6) throw new AppError("Новый пароль должен быть не короче 6 символов");
    if (next !== repeat) throw new AppError("Пароли не совпадают");
    const user = await prisma.user.findUnique({ where: { id: u.id } });
    if (!user?.passwordHash || !(await bcrypt.compare(current, user.passwordHash)))
      throw new AppError("Текущий пароль неверен");
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(next, 10) } });
    await setSession(u);
  }, "/settings?ok=" + encodeURIComponent("Пароль изменён"));
}

export async function linkTelegramAction() {
  const u = await need();
  if (u.role === "viewer") redirect(`/settings?e=${encodeURIComponent("Демо-режим: изменения недоступны")}`);
  const { code } = await createBindCode(u.id);
  redirect(`/settings?link=${code}#telegram`);
}

export async function unlinkTelegramAction(f: FormData) {
  const u = await need();
  denyDemo(u.role);
  const back = safeBack(t(f, "back"), "/staff");
  return run(back, async () => {
    const linkId = t(f, "linkId");
    const userId = t(f, "userId") || u.id;
    const target = await prisma.user.findFirst({
      where: { id: userId, companyId: u.companyId },
      select: { id: true, name: true },
    });
    if (!target) throw new AppError("Сотрудник не найден");
    if (u.role !== "owner" && target.id !== u.id) throw new AppError("Нет доступа к этому действию");

    if (linkId) {
      const removed = await prisma.telegramLink.deleteMany({ where: { id: linkId, userId: target.id } });
      if (removed.count !== 1) throw new AppError("Привязка не найдена");
    } else {
      await prisma.telegramLink.deleteMany({ where: { userId: target.id } });
    }

    if (u.role === "owner" && target.id !== u.id) {
      // Отвязка сотрудника владельцем — фиксируем в серверном логе.
      console.log(
        `[telegram] владелец ${u.name} (${u.id}) отвязал Telegram сотрудника ${target.name} (${target.id}) в ${new Date().toISOString()}`,
      );
    }
  }, `${back}?ok=${encodeURIComponent("Telegram отвязан")}`);
}

// Вход по одноразовой ссылке из Telegram. Токен гасится только по POST.
export async function tgLoginAction(f: FormData) {
  let claim: Awaited<ReturnType<typeof consumeLoginToken>> = null;
  try {
    claim = await consumeLoginToken(t(f, "token"));
  } catch (error) {
    // Не показываем человеку внутренние детали ошибки.
    console.error("Не удалось погасить ссылку входа:", error);
  }
  if (!claim) {
    redirect(`/login/tg?e=${encodeURIComponent("Ссылка недействительна или устарела. Запросите новую в боте.")}`);
  }
  const user = claim.user;
  await setSession({ id: user.id, companyId: user.companyId, role: user.role, name: user.name });
  redirect(safeRedirect(claim.redirectTo));
}

export async function setStaffCredentialsAction(f: FormData) {
  const u = await need();
  return run("/staff", async () => {
    allow(u.role, ["owner"]);
    const userId = t(f, "userId");
    const phoneRaw = t(f, "phone");
    const password = t(f, "password");
    if (!userId || !phoneRaw || password.length < 6)
      throw new AppError("Выберите сотрудника, укажите телефон и пароль (не короче 6 символов)");
    const target = await prisma.user.findFirst({ where: { id: userId, companyId: u.companyId }, select: { id: true } });
    if (!target) throw new AppError("Сотрудник не найден");
    if (phoneKey(phoneRaw).length < 9) throw new AppError("Проверьте номер телефона");
    const phone = normalizePhone(phoneRaw);
    const clash = await prisma.user.findFirst({
      where: { phone: { in: phoneVariants(phone) }, NOT: { id: target.id } },
      select: { id: true },
    });
    if (clash) throw new AppError("Этот телефон уже занят другим сотрудником");
    await prisma.user.update({
      where: { id: target.id },
      data: { phone, passwordHash: await bcrypt.hash(password, 10) },
    });
  }, "/staff?ok=" + encodeURIComponent("Доступ в веб-панель сохранён"));
}

export async function updatePrefsAction(f: FormData) {
  const u = await need();
  return run("/settings", async () => {
    allow(u.role, ["owner"]);
    const language = t(f, "language") === "uz" ? "uz" : "ru";
    const morningReport = t(f, "morningReport") === "on";
    const reportTime = /^\d{2}:\d{2}$/.test(t(f, "reportTime")) ? t(f, "reportTime") : "09:00";
    let forecast;
    try {
      forecast = parseForecastSettings({
        forecastDays: asInt(t(f, "forecastDays"), 30),
        lowDays: asInt(t(f, "lowDays"), 7),
        staleDays: asInt(t(f, "staleDays"), 60),
      });
    } catch (e) {
      throw new AppError(e instanceof Error ? e.message : "Проверьте пороговые значения");
    }
    await prisma.company.update({
      where: { id: u.companyId },
      data: { language, morningReport, reportTime, ...forecast },
    });
  }, "/settings?ok=" + encodeURIComponent("Настройки сохранены"));
}

// Ежемесячный отчёт владельцам: день 1–28 или последний (0), час по Ташкенту.
export async function updateReportAction(f: FormData) {
  const u = await need();
  return run("/settings", async () => {
    allow(u.role, ["owner"]);
    denyDemo(u.role);
    const reportEnabled = t(f, "reportEnabled") === "on";
    const rawDay = t(f, "reportDay");
    const reportDay = rawDay === "last" ? 0 : asInt(rawDay, 1);
    if (!Number.isFinite(reportDay) || (reportDay !== 0 && (reportDay < 1 || reportDay > 28)))
      throw new AppError("День отчёта: с 1 по 28 или последний день месяца");
    const reportHour = asInt(t(f, "reportHour"), 9);
    if (!Number.isFinite(reportHour) || reportHour < 0 || reportHour > 23)
      throw new AppError("Час отчёта: от 0 до 23");
    await prisma.company.update({
      where: { id: u.companyId },
      data: { reportEnabled, reportDay, reportHour },
    });
  }, "/settings?ok=" + encodeURIComponent("Настройки месячного отчёта сохранены"));
}

// План месяца в деньгах: владелец задаёт ориентир, отчёт показывает факт.
export async function updatePlanAction(f: FormData) {
  const u = await need();
  return run("/reports", async () => {
    allow(u.role, ["owner"]);
    denyDemo(u.role);
    const planIn = asMoney(t(f, "planIn")), planOut = asMoney(t(f, "planOut"));
    if (!Number.isFinite(planIn) || !Number.isFinite(planOut))
      throw new AppError("План должен быть целым числом в сумах");
    await prisma.company.update({ where: { id: u.companyId }, data: { planInMonth: planIn, planOutMonth: planOut } });
  }, "/reports?ok=" + encodeURIComponent("План месяца сохранён"));
}

// Ручное продление тарифа: проверка прав на сервере — userId должен быть в PLATFORM_ADMIN_IDS,
// роль внутри компании (owner/warehouse/...) не даёт права продлевать тариф.
export async function extendCompanyPlanAction(f: FormData) {
  const u = await need();
  const companyId = t(f, "companyId");
  const rawBack = t(f, "back");
  const back = rawBack
    ? safeBack(rawBack, "/admin/companies")
    : companyId
      ? `/admin/companies?company=${encodeURIComponent(companyId)}`
      : "/admin/companies";

  return run(
    back,
    async () => {
      denyDemo(u.role);
      if (!isPlatformAdmin(u.id)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
      const operationId = safeOperationId(t(f, "operationId"));
      const plan = t(f, "plan");
      const months = asInt(t(f, "months"), NaN);
      await extendPlanManually({
        actorUserId: u.id,
        companyId,
        plan,
        months,
        amount: asMoney(t(f, "amount")),
        method: t(f, "method"),
        note: t(f, "note") || null,
        operationId,
      });
      logAdminAction({ actorUserId: u.id, action: "billing.extend", target: companyId, meta: { plan, months } });
    },
    withQuery(back, "ok", "Тариф продлён / Tarif uzaytirildi"),
  );
}

// Разрешаем отрицательную сумму: исправление ошибки — только новой записью (таблица append-only).
const asSignedMoney = (value: string) => {
  const cleaned = value.replace(/[^\d-]/g, "");
  const negative = cleaned.startsWith("-");
  const digits = cleaned.replace(/[^\d]/g, "");
  if (!digits) return NaN;
  const n = Number(digits);
  if (!Number.isSafeInteger(n)) return NaN;
  return negative ? -n : n;
};

export async function createExpenseAction(f: FormData) {
  const u = await need();
  const back = safeBack(t(f, "back"), "/admin/finance");
  return run(back, async () => {
    denyDemo(u.role);
    if (!isPlatformAdmin(u.id)) throw new AppError(BILLING_ADMIN_ONLY_MESSAGE);
    const dateStr = t(f, "date");
    const date = dateStr
      ? localDateToUtc(dateStr) ?? (() => { throw new AppError("Некорректная дата / Sana noto'g'ri"); })()
      : new Date();
    const category = t(f, "category");
    const amount = asSignedMoney(t(f, "amount"));
    const note = t(f, "note") || null;
    const row = await createExpense({ actorUserId: u.id, date, category, amount, note });
    logAdminAction({ actorUserId: u.id, action: "expense.create", target: row.id, meta: { category, amount } });
  }, withQuery(back, "ok", "Расход записан / Xarajat yozildi"));
}

export type ImportRowInput = {
  name: string;
  stock: number;
  minStock: number;
  purchasePrice: number;
  barcode?: string;
  line?: number;
};

export type ImportOutcome = {
  created: number;
  stocked: number;
  errors: { row: number; message: string }[];
};

const IMPORT_LIMIT = 500;

// Импорт товаров из Excel/CSV. Остаток создаётся приходным движением,
// чтобы правило «остаток = приходы − расходы» не нарушалось.
export async function importProductsAction(payload: ImportRowInput[]): Promise<ImportOutcome> {
  const u = await need();
  const errors: ImportOutcome["errors"] = [];
  if (u.role === "viewer") return { created: 0, stocked: 0, errors: [{ row: 0, message: "Демо-режим: изменения недоступны" }] };
  if (u.role !== "owner" && u.role !== "warehouse")
    return { created: 0, stocked: 0, errors: [{ row: 0, message: "Импорт доступен владельцу и кладовщику" }] };

  const rows = Array.isArray(payload) ? payload : [];
  if (rows.length === 0) return { created: 0, stocked: 0, errors: [{ row: 0, message: "Нет строк для импорта" }] };
  if (rows.length > IMPORT_LIMIT)
    return { created: 0, stocked: 0, errors: [{ row: 0, message: `За один раз можно импортировать не больше ${IMPORT_LIMIT} товаров` }] };

  const existing = await prisma.product.findMany({ where: { companyId: u.companyId }, select: { name: true } });
  const names = new Set(existing.map((p) => p.name.trim().toLowerCase()));
  let created = 0;
  let stocked = 0;

  for (let i = 0; i < rows.length; i++) {
    const line = Number(rows[i]?.line) || i + 1;
    const name = String(rows[i]?.name ?? "").trim();
    const stock = Number(rows[i]?.stock);
    const minStock = Number(rows[i]?.minStock);
    const purchasePrice = Number(rows[i]?.purchasePrice);

    if (!name || name.length > 120) { errors.push({ row: line, message: "Пустое или слишком длинное название" }); continue; }
    if (names.has(name.toLowerCase())) { errors.push({ row: line, message: `Товар «${name}» уже есть в базе` }); continue; }
    if (!Number.isSafeInteger(stock) || stock < 0) { errors.push({ row: line, message: "Остаток должен быть целым числом ≥ 0" }); continue; }
    if (!Number.isSafeInteger(minStock) || minStock < 0) { errors.push({ row: line, message: "Минимум должен быть целым числом ≥ 0" }); continue; }
    const barcode = normalizeBarcode(String(rows[i]?.barcode ?? ""));
    if (barcode && barcode.length > 64) { errors.push({ row: line, message: "Штрихкод слишком длинный" }); continue; }
    if (!Number.isSafeInteger(purchasePrice) || purchasePrice < 0) { errors.push({ row: line, message: "Цена должна быть целым числом ≥ 0" }); continue; }

    try {
      const p = await prisma.product.create({
        data: {
          companyId: u.companyId,
          name,
          barcode,
          minStock,
          purchasePrice: purchasePrice > 0 ? purchasePrice : null,
        },
      });
      names.add(name.toLowerCase());
      created += 1;
      if (stock > 0) {
        await addMovement({
          companyId: u.companyId,
          userId: u.id,
          productId: p.id,
          type: "IN",
          quantity: stock,
          note: "Импорт из Excel",
        });
        stocked += 1;
      }
    } catch (e) {
      if (isBarcodeConflict(e)) {
        errors.push({ row: line, message: `Штрихкод «${barcode}» уже есть в этой компании` });
      } else {
        errors.push({ row: line, message: e instanceof AppError ? e.message : "Не удалось сохранить строку" });
      }
    }
  }

  return { created, stocked, errors };
}
