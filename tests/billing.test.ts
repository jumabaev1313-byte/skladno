import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { sessionKey } from "../src/lib/token";
import {
  activatePlanLinkAction,
  createPlanLinkAction,
  loginAction,
  registerAction,
  revokePlanLinkAction,
} from "../src/app/actions";
import TariffPage from "../src/app/(app)/tariff/page";
import AdminCompaniesPage from "../src/app/(app)/admin/companies/page";
import AdminLinksPage from "../src/app/(app)/admin/links/page";
import LoginPage from "../src/app/login/page";
import ActivatePage from "../src/app/activate/[code]/page";
import { prisma } from "../src/lib/db";
import { addMovement, applyInventory, AppError, cancelMovement, DuplicateOperationError } from "../src/lib/movements";
import { returnMovement } from "../src/lib/returns";
import {
  deleteReservation,
  getAvailableStockMap,
  releaseOrderReservations,
  upsertOrderItem,
  upsertReservation,
} from "../src/lib/reservations";
import { movementReportTotals } from "../src/lib/reports";
import { toCsv } from "../src/lib/format";
import { formatExpenseDate } from "../src/lib/admin-metrics";
import {
  addMonthsClamped,
  BILLING_ADMIN_ONLY_MESSAGE,
  BILLING_PAYMENTS_FORBIDDEN_MESSAGE,
  BILLING_READONLY_MESSAGE,
  DAY_MS,
  extendPlanManually,
  isPlanExpired,
  listCompaniesForBillingAdmin,
  listVisiblePlanPayments,
  nextPaidUntilAfterExtension,
  tariffState,
  TRIAL_DAYS,
  trialPaidUntil,
} from "../src/lib/billing";
import {
  activatePlanLink,
  clearActivationAttempts,
  createPlanLink,
  getActivatablePlanLink,
  hashLinkCode,
  listPlanLinksForAdmin,
  planLinkStatus,
  PLAN_LINK_INVALID_MESSAGE,
  PLAN_LINK_NOT_OWNER_MESSAGE,
  PLAN_LINK_TOO_MANY_MESSAGE,
  PLAN_LINK_TTL_DAYS,
  revokePlanLink,
} from "../src/lib/plan-links";
import { BillingReadOnlyError } from "../src/lib/errors";

const { cookieStore } = vi.hoisted(() => ({
  cookieStore: new Map<string, string>(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (cookieStore.has(k) ? { name: k, value: cookieStore.get(k)! } : undefined),
    set: (k: string, v: string) => {
      cookieStore.set(k, v);
    },
    delete: (k: string) => {
      cookieStore.delete(k);
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

async function signIn(sess: { id: string; companyId: string; role: string; name: string }) {
  const token = await new SignJWT({ ...sess })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(sessionKey());
  cookieStore.set("s", token);
}

function hasNamedInput(node: unknown, name: string): boolean {
  if (node == null || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((n) => hasNamedInput(n, name));
  const props = (node as { props?: Record<string, unknown> }).props;
  if (!props) return false;
  if (props.name === name) return true;
  return Object.values(props).some((v) => hasNamedInput(v, name));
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

function hiddenNext(node: unknown): unknown {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) return node.map(hiddenNext).find((v) => v !== undefined);
  const props = (node as { props?: Record<string, unknown> }).props;
  if (props?.name === "next") return props.value;
  if (!props) return undefined;
  for (const v of Object.values(props)) {
    const found = hiddenNext(v);
    if (found !== undefined) return found;
  }
  return undefined;
}

let cid = "", oid = "", wid = "", pid = "", orderId = "";
let cidB = "", oidB = "";
let adminUid = "";
const ORIGINAL_ADMIN_ENV = process.env.PLATFORM_ADMIN_IDS;

const qty = async () => (await prisma.stock.findUnique({ where: { productId: pid } }))?.quantity ?? 0;
const paidUntilOf = async (companyId = cid) =>
  (await prisma.company.findUniqueOrThrow({ where: { id: companyId } })).paidUntil;
const mv = (type: "IN" | "OUT", quantity: number, extra: object = {}) =>
  addMovement({ companyId: cid, userId: oid, productId: pid, type, quantity, ...extra });
const setExpiry = (date: Date | null, companyId = cid) =>
  prisma.company.update({ where: { id: companyId }, data: { paidUntil: date } });
const extend = (extra: Partial<Parameters<typeof extendPlanManually>[0]> = {}) =>
  extendPlanManually({
    actorUserId: adminUid,
    companyId: cid,
    plan: "business",
    months: 1,
    amount: 250000,
    method: "transfer",
    note: "Оплата по счёту",
    ...extra,
  });

beforeAll(async () => {
  // Асинхронный запуск, чтобы execSync не блокировал event loop воркера и RPC-таймеры vitest.
  await promisify(execFile)(
    process.execPath,
    ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", "--force-reset"],
    { env: { ...process.env, DATABASE_URL: "file:./test.db" }, windowsHide: true },
  );
}, 240_000);

beforeEach(async () => {
  process.env.PLATFORM_ADMIN_IDS = "";
  cookieStore.clear();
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

  const a = await prisma.company.create({
    data: {
      name: "A",
      users: {
        create: [
          { name: "owner-a", phone: "1", passwordHash: "x", role: "owner" },
          { name: "wh-a", phone: "2", passwordHash: "x", role: "warehouse" },
          { name: "platform-admin", phone: "3", passwordHash: "x", role: "warehouse" },
        ],
      },
      products: { create: [{ name: "Профиль", baseUnit: "шт." }] },
      orders: { create: [{ number: "A-1", clientName: "Клиент А" }] },
    },
    include: { users: true, products: true, orders: true },
  });
  cid = a.id;
  oid = a.users.find((u) => u.role === "owner")!.id;
  wid = a.users.find((u) => u.name === "wh-a")!.id;
  adminUid = a.users.find((u) => u.name === "platform-admin")!.id;
  pid = a.products[0].id;
  orderId = a.orders[0].id;

  const b = await prisma.company.create({
    data: {
      name: "Компания-Б-Тест",
      users: { create: [{ name: "owner-b", phone: "11", passwordHash: "x", role: "owner" }] },
    },
    include: { users: true },
  });
  cidB = b.id;
  oidB = b.users[0].id;

  for (const ip of ["203.0.113.10", "unknown"]) {
    clearActivationAttempts(ip);
    for (const uid of [oid, oidB, wid, adminUid]) clearActivationAttempts(ip, uid);
  }

  process.env.PLATFORM_ADMIN_IDS = adminUid;
  await mv("IN", 10);
  await upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 2 });
});

afterEach(() => {
  if (ORIGINAL_ADMIN_ENV === undefined) delete process.env.PLATFORM_ADMIN_IDS;
  else process.env.PLATFORM_ADMIN_IDS = ORIGINAL_ADMIN_ENV;
});

describe("срок тарифа истёк: только чтение", () => {
  it("запрещает движения, возвраты, инвентаризацию, резервы и сторно, но чтение/отчёты/экспорт работают и данные не скрыты", async () => {
    const out = await mv("OUT", 3);
    await setExpiry(new Date(Date.now() - 2 * DAY_MS));

    expect(isPlanExpired(await paidUntilOf())).toBe(true);

    // Движения приход/расход
    await expect(mv("IN", 1)).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(mv("OUT", 1)).rejects.toThrow(AppError);
    await expect(mv("OUT", 1)).rejects.toThrow(BillingReadOnlyError);

    // Сторно движения
    await expect(
      cancelMovement({ companyId: cid, userId: oid, userRole: "owner", movementId: out.id, todayStart: new Date(0) }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Возврат
    await expect(
      returnMovement({
        companyId: cid, userId: oid, userRole: "owner", todayStart: new Date(0),
        movementId: out.id, quantity: 1, reason: "Брак",
      }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Инвентаризация, включая инвентаризацию без разницы (создаёт только InventorySession)
    await expect(
      applyInventory({
        companyId: cid, userId: oid, actorRole: "owner",
        items: [{ productId: pid, actualQty: await qty() }],
      }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(
      applyInventory({
        companyId: cid, userId: oid, actorRole: "owner",
        items: [{ productId: pid, actualQty: 5 }],
      }),
    ).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Резервы и позиции заказов
    await expect(upsertReservation({ companyId: cid, orderId, productId: pid, quantity: 4 })).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(upsertOrderItem({ companyId: cid, orderId, productId: pid, quantity: 5 })).rejects.toThrow(BILLING_READONLY_MESSAGE);
    const res = await prisma.reservation.findFirstOrThrow({ where: { companyId: cid } });
    await expect(deleteReservation({ companyId: cid, reservationId: res.id })).rejects.toThrow(BILLING_READONLY_MESSAGE);
    await expect(releaseOrderReservations({ companyId: cid, orderId })).rejects.toThrow(BILLING_READONLY_MESSAGE);

    // Остаток не изменился, резерв не удалён
    expect(await qty()).toBe(7);
    expect(await prisma.reservation.count({ where: { companyId: cid } })).toBe(1);
    expect(await prisma.movement.count({ where: { companyId: cid } })).toBe(2);
    expect(await prisma.inventorySession.count({ where: { companyId: cid } })).toBe(0);

    // Чтение остатков, отчёты и экспорт разрешены
    const products = await prisma.product.findMany({ where: { companyId: cid } });
    expect(products).toHaveLength(1);
    const available = await getAvailableStockMap(cid, [pid]);
    expect(available.has(pid)).toBe(true);
    const movements = await prisma.movement.findMany({ where: { companyId: cid } });
    const totals = movementReportTotals(
      movements.map((m) => ({
        ...m,
        type: m.type as "IN" | "OUT",
        kind: m.kind as "normal" | "inventory" | "reversal" | "return",
      })),
    );
    expect(totals.incomeQty).toBe(10);
    expect(totals.expenseQty).toBe(3);
    const csv = toCsv([["Остаток"], [await qty()]]);
    expect(csv).toContain("7");
  });
});

describe("paidUntil = NULL означает «без ограничений»", () => {
  it("у новой компании paidUntil = NULL, тариф активен, записи разрешены", async () => {
    const company = await prisma.company.findUniqueOrThrow({ where: { id: cid } });
    expect(company.paidUntil).toBeNull();
    expect(company.plan).toBe("trial");
    expect(tariffState(null)).toBe("active");
    expect(tariffState(undefined)).toBe("active");
    expect(isPlanExpired(null)).toBe(false);

    await mv("IN", 5);
    expect(await qty()).toBe(15);
    await upsertOrderItem({ companyId: cid, orderId, productId: pid, quantity: 3 });
    expect(await prisma.orderItem.count({ where: { companyId: cid } })).toBe(1);
  });

  it("статусы active / expiring (7 дней) / expired считаются точно на границах", () => {
    const now = new Date("2026-12-28T12:00:00.000Z");
    expect(tariffState(new Date(now.getTime() - 1), now)).toBe("expired");
    expect(tariffState(now, now)).toBe("expired");
    expect(tariffState(new Date(now.getTime() + 7 * DAY_MS), now)).toBe("expiring");
    expect(tariffState(new Date(now.getTime() + DAY_MS), now)).toBe("expiring");
    expect(tariffState(new Date(now.getTime() + 7 * DAY_MS + 1), now)).toBe("active");
  });
});

describe("ручное продление сдвигает paidUntil", () => {
  it("от будущей даты окончания, если срок ещё не прошёл", async () => {
    const now = new Date("2026-12-28T10:00:00.000Z");
    const future = new Date("2027-01-15T10:00:00.000Z");
    await setExpiry(future);

    const r = await extend({ months: 2, plan: "pro", now, operationId: "ext-future-1" });
    const expected = addMonthsClamped(future, 2);
    expect(r.paidUntil.toISOString()).toBe(expected.toISOString());
    expect(r.previousPaidUntil?.toISOString()).toBe(future.toISOString());

    const company = await prisma.company.findUniqueOrThrow({ where: { id: cid } });
    expect(company.paidUntil?.toISOString()).toBe(expected.toISOString());
    expect(company.plan).toBe("pro");
    expect(company.billingNote).toBe("Оплата по счёту");

    const row = await prisma.planPayment.findFirstOrThrow({ where: { companyId: cid } });
    expect(row).toMatchObject({
      companyId: cid, plan: "pro", months: 2, amount: 250000, method: "transfer",
      note: "Оплата по счёту", createdBy: adminUid, operationId: "ext-future-1",
    });
  });

  it("от текущей даты (сегодня), если срок уже прошёл, и компания снова может писать", async () => {
    const now = new Date();
    await setExpiry(new Date(now.getTime() - 10 * DAY_MS));
    await expect(mv("IN", 1)).rejects.toThrow(BILLING_READONLY_MESSAGE);

    const r = await extend({ months: 1, now, operationId: "ext-past-1" });
    expect(r.paidUntil.toISOString()).toBe(addMonthsClamped(now, 1).toISOString());
    expect(r.paidUntil.getTime()).toBeGreaterThan(now.getTime());
    expect(tariffState(r.paidUntil, now)).not.toBe("expired");

    await mv("IN", 4);
    expect(await qty()).toBe(14);
  });

  it("от текущей даты, если paidUntil был NULL, и ограничение дня конца месяца", async () => {
    const now = new Date("2026-01-31T09:00:00.000Z");
    expect(await paidUntilOf()).toBeNull();
    const r = await extend({ months: 1, now, operationId: "ext-null-1" });
    // 31 января + 1 месяц = 28 февраля (без перехода в март)
    expect(r.paidUntil.toISOString()).toBe("2026-02-28T09:00:00.000Z");
    expect(nextPaidUntilAfterExtension(null, 1, now).toISOString()).toBe("2026-02-28T09:00:00.000Z");
  });
});

describe("продлевать может только администратор платформы из env", () => {
  it("владелец компании (роль owner), не входящий в PLATFORM_ADMIN_IDS, не может продлить", async () => {
    const before = await paidUntilOf();
    await expect(extend({ actorUserId: oid })).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(0);
    expect((await paidUntilOf())?.getTime() ?? null).toBe(before?.getTime() ?? null);
  });

  it("пользователь из PLATFORM_ADMIN_IDS может продлить даже при складской роли в своей компании", async () => {
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { id: adminUid } });
    expect(adminUser.role).toBe("warehouse");
    const r = await extend({ actorUserId: adminUid });
    expect(r.payment.createdBy).toBe(adminUid);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(1);
  });
});

describe("компания видит только свои платежи", () => {
  it("чужие платежи недоступны владельцу компании, доступны только своей компании", async () => {
    await extend({ companyId: cid, operationId: "pay-a" });
    await extend({ companyId: cidB, operationId: "pay-b", note: "Платёж B" });

    const ownList = await listVisiblePlanPayments({ id: oid, companyId: cid });
    expect(ownList).toHaveLength(1);
    expect(ownList[0].companyId).toBe(cid);
    expect(ownList[0].operationId).toBe("pay-a");

    await expect(listVisiblePlanPayments({ id: oid, companyId: cid }, cidB))
      .rejects.toThrow(BILLING_PAYMENTS_FORBIDDEN_MESSAGE);

    // Платформенный админ видит журнал выбранной компании
    const adminView = await listVisiblePlanPayments({ id: adminUid, companyId: cid }, cidB);
    expect(adminView).toHaveLength(1);
    expect(adminView[0].operationId).toBe("pay-b");
  });
});

describe("двойной клик продления (operationId как в #46)", () => {
  it("повтор с тем же operationId не создаёт вторую запись и не сдвигает срок дважды", async () => {
    const future = new Date(Date.now() + 20 * DAY_MS);
    await setExpiry(future);
    const key = "double-click-1";

    await extend({ months: 1, operationId: key });
    const afterFirst = await paidUntilOf();
    expect(afterFirst?.toISOString()).toBe(addMonthsClamped(future, 1).toISOString());

    await expect(extend({ months: 1, operationId: key })).rejects.toThrow(DuplicateOperationError);
    expect(await prisma.planPayment.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(1);
    expect((await paidUntilOf())?.toISOString()).toBe(afterFirst?.toISOString());
  });

  it("одновременный двойной запрос создаёт ровно одну запись", async () => {
    const future = new Date(Date.now() + 20 * DAY_MS);
    await setExpiry(future);
    const key = "race-extend-1";
    const results = await Promise.allSettled([
      extend({ months: 3, operationId: key }),
      extend({ months: 3, operationId: key }),
      extend({ months: 3, operationId: key }),
    ]);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await prisma.planPayment.count({ where: { companyId: cid, operationId: key } })).toBe(1);
    const expected = addMonthsClamped(future, 3).toISOString();
    expect((await paidUntilOf())?.toISOString()).toBe(expected);
  });

  it("тот же ключ с другой суммой отклоняется, разные ключи накапливаются (append-only)", async () => {
    await extend({ months: 1, amount: 100000, operationId: "seq-1" });
    await expect(extend({ months: 1, amount: 200000, operationId: "seq-1" })).rejects.toThrow(AppError);
    await extend({ months: 1, amount: 100000, operationId: "seq-2" });

    const rows = await prisma.planPayment.findMany({ where: { companyId: cid }, orderBy: { createdAt: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.operationId)).toEqual(["seq-1", "seq-2"]);
  });
});

describe("регистрация новой компании", () => {
  it("ставит plan=trial и paidUntil = сегодня + 14 дней, существующие компании не меняет", async () => {
    const existingUntil = new Date("2027-06-01T00:00:00.000Z");
    await setExpiry(existingUntil, cid);
    const beforeMs = Date.now();

    const fd = new FormData();
    fd.set("company", "Новая компания");
    fd.set("name", "Новый владелец");
    fd.set("phone", "+998901234567");
    fd.set("password", "secret123");
    await expect(registerAction(fd)).rejects.toThrow("NEXT_REDIRECT:/dashboard");

    const created = await prisma.company.findFirstOrThrow({
      where: { name: "Новая компания" },
      include: { users: true },
    });
    expect(created.plan).toBe("trial");
    expect(created.paidUntil).not.toBeNull();
    expect(created.paidUntil!.getTime()).toBeGreaterThanOrEqual(beforeMs + TRIAL_DAYS * DAY_MS - 5000);
    expect(created.paidUntil!.getTime()).toBeLessThanOrEqual(Date.now() + TRIAL_DAYS * DAY_MS + 5000);
    expect(trialPaidUntil(new Date(beforeMs)).getTime()).toBe(beforeMs + TRIAL_DAYS * DAY_MS);
    expect(tariffState(created.paidUntil, new Date(beforeMs))).toBe("active");
    expect(created.users[0].role).toBe("owner");

    // Существующая компания не тронута
    expect((await prisma.company.findUniqueOrThrow({ where: { id: cid } })).paidUntil?.toISOString())
      .toBe(existingUntil.toISOString());
  });
});

describe("выбор компании в форме продления только для PLATFORM_ADMIN_IDS", () => {
  it("не админ не получает список компаний, не видит форму продления на «Тариф» и получает 404 на /admin/companies", async () => {
    process.env.PLATFORM_ADMIN_IDS = "";
    await expect(listCompaniesForBillingAdmin(oid)).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);

    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });
    const tree = await TariffPage({ searchParams: Promise.resolve({}) });
    expect(hasNamedInput(tree, "companyId")).toBe(false);
    expect(hasNamedInput(tree, "operationId")).toBe(false);
    expect(collectText(tree)).not.toContain("Компания-Б-Тест");
    await expect(AdminCompaniesPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("админ получает список (название, план, paidUntil) и видит выбор любой компании на /admin/companies", async () => {
    const untilB = new Date("2026-01-10T00:00:00.000Z");
    await setExpiry(untilB, cidB);
    await prisma.company.update({ where: { id: cidB }, data: { plan: "pro" } });
    process.env.PLATFORM_ADMIN_IDS = oid;

    const list = await listCompaniesForBillingAdmin(oid);
    expect(list).toHaveLength(2);
    const rowB = list.find((c) => c.id === cidB)!;
    expect(rowB.name).toBe("Компания-Б-Тест");
    expect(rowB.plan).toBe("pro");
    expect(rowB.paidUntil?.toISOString()).toBe(untilB.toISOString());

    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });
    const tree = await AdminCompaniesPage({ searchParams: Promise.resolve({ company: cidB }) });
    expect(hasNamedInput(tree, "companyId")).toBe(true);
    expect(hasNamedInput(tree, "operationId")).toBe(true);
    const text = collectText(tree);
    expect(text).toContain("Компания-Б-Тест");
    expect(text).toContain("Pro");
    expect(text).toContain(formatExpenseDate(untilB));
  });
});

describe("активация тарифа по одноразовой ссылке", () => {
  const ip = "203.0.113.10";
  const createLink = (extra: Partial<Parameters<typeof createPlanLink>[0]> = {}) =>
    createPlanLink({
      actorUserId: adminUid,
      plan: "start",
      months: 2,
      amount: 300000,
      note: "Промо по ссылке",
      ...extra,
    });
  const activate = (code: string, extra: Partial<Parameters<typeof activatePlanLink>[0]> = {}) =>
    activatePlanLink({
      code,
      actorUserId: oid,
      companyId: cid,
      actorRole: "owner",
      ip,
      ...extra,
    });
  const lookup = (code: string, userId = oid, companyId = cid) =>
    getActivatablePlanLink(code, { userId, ip, companyId });

  it("успешная активация: хэш вместо кода в БД, paidUntil и PlanPayment(method=link)", async () => {
    const before = Date.now();
    const { link, code } = await createLink({ months: 3, amount: 450000, note: "Весенний промо" });
    expect(code.length).toBeGreaterThanOrEqual(32);
    expect(link.status).toBe("pending");
    expect(link.expiresAt.getTime()).toBeGreaterThanOrEqual(before + PLAN_LINK_TTL_DAYS * DAY_MS - 1000);
    expect(link.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + PLAN_LINK_TTL_DAYS * DAY_MS + 1000);

    const row = await prisma.planLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(row.tokenHash).toBe(hashLinkCode(code));
    expect(JSON.stringify(row)).not.toContain(code);
    expect(JSON.stringify(row)).not.toContain("/activate/");
    expect(await lookup(code)).toMatchObject({ id: link.id, plan: "start", months: 3, amount: 450000 });

    const r = await activate(code);
    expect(r.payment).toMatchObject({
      companyId: cid, plan: "start", months: 3, amount: 450000,
      method: "link", note: "Весенний промо", operationId: `plan-link:${link.id}`, createdBy: oid,
    });
    expect(JSON.stringify(r.payment)).not.toContain(code);

    const company = await prisma.company.findUniqueOrThrow({ where: { id: cid } });
    expect(company.plan).toBe("start");
    expect(company.paidUntil?.toISOString()).toBe(r.paidUntil.toISOString());
    expect(company.billingNote).toBe("Весенний промо");

    const after = await prisma.planLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(after.usedAt).not.toBeNull();
    expect(after.usedByCompanyId).toBe(cid);
    expect(after.revokedAt).toBeNull();
    expect(planLinkStatus(after)).toBe("used");
    expect(await lookup(code)).toBeNull();
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(1);
  });

  it("повторная активация не проходит: одна запись и один сдвиг срока", async () => {
    const future = new Date(Date.now() + 20 * DAY_MS);
    await setExpiry(future);
    const { link, code } = await createLink({ months: 2 });
    const first = await activate(code);
    expect(first.paidUntil.toISOString()).toBe(addMonthsClamped(future, 2).toISOString());

    await expect(activate(code)).rejects.toThrow(PLAN_LINK_INVALID_MESSAGE);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(1);
    expect((await paidUntilOf())?.toISOString()).toBe(first.paidUntil.toISOString());
  });

  it("параллельные запросы активируют ровно один раз", async () => {
    const future = new Date(Date.now() + 20 * DAY_MS);
    await setExpiry(future);
    const { link, code } = await createLink({ months: 2 });
    const results = await Promise.allSettled([
      activate(code),
      activate(code),
      activate(code),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(2);
    expect(await prisma.planPayment.count({ where: { companyId: cid, operationId: `plan-link:${link.id}` } })).toBe(1);
    expect((await paidUntilOf())?.toISOString()).toBe(addMonthsClamped(future, 2).toISOString());
  });

  it("просроченная ссылка не активируется", async () => {
    const { link, code } = await createLink({
      now: new Date(Date.now() - (PLAN_LINK_TTL_DAYS + 1) * DAY_MS),
    });
    expect(planLinkStatus(await prisma.planLink.findUniqueOrThrow({ where: { id: link.id } }))).toBe("expired");
    expect(await lookup(code)).toBeNull();
    await expect(activate(code)).rejects.toThrow(PLAN_LINK_INVALID_MESSAGE);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(0);
    expect(await prisma.company.findUniqueOrThrow({ where: { id: cid } })).toMatchObject({ plan: "trial", paidUntil: null });
  });

  it("отозванная ссылка не активируется, отзыв доступен только админу", async () => {
    const { link, code } = await createLink();
    await expect(revokePlanLink(oid, link.id)).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);
    await revokePlanLink(adminUid, link.id);

    expect(planLinkStatus(await prisma.planLink.findUniqueOrThrow({ where: { id: link.id } }))).toBe("revoked");
    expect(await lookup(code)).toBeNull();
    await expect(activate(code)).rejects.toThrow(PLAN_LINK_INVALID_MESSAGE);
    await expect(revokePlanLink(adminUid, link.id)).rejects.toThrow("Ссылка не найдена");
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(0);
  });

  it("ссылка, привязанная к компании, недоступна чужой компании", async () => {
    const { link, code } = await createLink({ companyId: cid });
    expect(await lookup(code, oidB, cidB)).toBeNull();
    await expect(
      activate(code, { actorUserId: oidB, companyId: cidB }),
    ).rejects.toThrow(PLAN_LINK_INVALID_MESSAGE);
    expect(await prisma.company.findUniqueOrThrow({ where: { id: cidB } })).toMatchObject({ plan: "trial", paidUntil: null });
    expect(await prisma.planPayment.count({ where: { companyId: cidB } })).toBe(0);

    await activate(code);
    expect((await prisma.planLink.findUniqueOrThrow({ where: { id: link.id } })).usedByCompanyId).toBe(cid);
  });

  it("активировать может только owner компании", async () => {
    const { code } = await createLink();
    await expect(
      activate(code, { actorUserId: wid, actorRole: "warehouse" }),
    ).rejects.toThrow(PLAN_LINK_NOT_OWNER_MESSAGE);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(0);

    await signIn({ id: wid, companyId: cid, role: "warehouse", name: "wh-a" });
    const tree = await ActivatePage({ params: Promise.resolve({ code }), searchParams: Promise.resolve({}) });
    expect(collectText(tree)).toContain("Активировать тариф может только владелец компании.");
    expect(hasNamedInput(tree, "code")).toBe(false);
  });

  it("не админ не создаёт и не отзывает ссылки, а также не видит список", async () => {
    const { link } = await createLink();
    await expect(createLink({ actorUserId: oid })).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);
    await expect(revokePlanLink(oid, link.id)).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);
    await expect(listPlanLinksForAdmin(oid)).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);
    await expect(listPlanLinksForAdmin(oidB)).rejects.toThrow(BILLING_ADMIN_ONLY_MESSAGE);

    const fdCreate = new FormData();
    fdCreate.set("plan", "start");
    fdCreate.set("months", "1");
    fdCreate.set("amount", "100000");
    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });
    const created = await createPlanLinkAction({ code: null, error: null }, fdCreate);
    expect(created.code).toBeNull();
    expect(created.error).toBe(BILLING_ADMIN_ONLY_MESSAGE);

    const fdRevoke = new FormData();
    fdRevoke.set("linkId", link.id);
    await expect(revokePlanLinkAction(fdRevoke)).rejects.toThrow(`NEXT_REDIRECT:/admin/links?e=${encodeURIComponent(BILLING_ADMIN_ONLY_MESSAGE)}`);
    expect(await prisma.planLink.count()).toBe(1);
  });

  it("сдвигает paidUntil от будущей даты и от прошедшей даты так же, как ручное продление", async () => {
    const now = new Date("2026-12-29T10:00:00.000Z");
    const future = new Date("2027-02-10T10:00:00.000Z");
    await setExpiry(future);
    const linkFuture = await createLink({ months: 2, now });
    const rFuture = await activate(linkFuture.code, { now });
    expect(rFuture.paidUntil.toISOString()).toBe(addMonthsClamped(future, 2).toISOString());
    expect(rFuture.previousPaidUntil?.toISOString()).toBe(future.toISOString());

    const past = new Date(now.getTime() - 10 * DAY_MS);
    await setExpiry(past);
    await expect(mv("IN", 1)).rejects.toThrow(BILLING_READONLY_MESSAGE);
    const linkPast = await createLink({ months: 1, plan: "business", now });
    const rPast = await activate(linkPast.code, { now });
    expect(rPast.paidUntil.toISOString()).toBe(addMonthsClamped(now, 1).toISOString());
    await mv("IN", 4);
    expect(await qty()).toBe(14);
  });

  it("createPlanLinkAction возвращает код только админу (без URL/cookie), повторный показ после рендера страницы отсутствует", async () => {
    process.env.PLATFORM_ADMIN_IDS = oid;
    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });

    const fd = new FormData();
    fd.set("plan", "start");
    fd.set("months", "1");
    fd.set("amount", "100000");
    const result = await createPlanLinkAction({ code: null, error: null }, fd);
    expect(result.error).toBeNull();
    expect(typeof result.code).toBe("string");
    expect((result.code ?? "").length).toBeGreaterThanOrEqual(32);

    // Код не кладётся в cookies/URL, только в состояние действия; в БД — только хэш.
    expect(cookieStore.size).toBe(1);
    expect([...cookieStore.keys()]).toEqual(["s"]);
    const rows = await prisma.planLink.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashLinkCode(result.code!));
    expect(JSON.stringify(rows)).not.toContain(result.code);

    // Страница ссылок сама по себе код не показывает (повторного показа нет).
    const tree = collectText(await AdminLinksPage({ searchParams: Promise.resolve({}) }));
    expect(tree.includes(result.code!)).toBe(false);

    // Не админ не получает код.
    process.env.PLATFORM_ADMIN_IDS = "";
    const denied = await createPlanLinkAction({ code: null, error: null }, fd);
    expect(denied.code).toBeNull();
    expect(denied.error).toBe(BILLING_ADMIN_ONLY_MESSAGE);
  });

  it("AdminLinksPage доступна только админу, а TariffPage не содержит админ-блоков", async () => {
    // PLATFORM_ADMIN_IDS: админ видит форму создания ссылки и список ссылок.
    process.env.PLATFORM_ADMIN_IDS = oid;
    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });
    const { code } = await createLink({ actorUserId: oid, companyId: cidB });
    const adminTree = collectText(await AdminLinksPage({ searchParams: Promise.resolve({}) }));
    expect(adminTree.includes("Создать ссылку активации")).toBe(true);
    expect(adminTree.includes("Активна")).toBe(true);
    // Код/хэш не попадают в страницу.
    expect(adminTree.includes(code)).toBe(false);
    const tariffAdminTree = collectText(await TariffPage({ searchParams: Promise.resolve({}) }));
    expect(tariffAdminTree.includes("Создать ссылку")).toBe(false);

    // Обычный owner (не админ): страницу тарифа видит, /admin/links отдаёт 404.
    process.env.PLATFORM_ADMIN_IDS = "";
    const ownerTree = collectText(await TariffPage({ searchParams: Promise.resolve({}) }));
    expect(ownerTree.includes("Тариф")).toBe(true);
    expect(ownerTree.includes("Создать ссылку")).toBe(false);
    expect(ownerTree.includes("Ссылки активации тарифа")).toBe(false);
    expect(ownerTree.includes(code)).toBe(false);
    await expect(AdminLinksPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("чужие компании не видят ссылки; админ видит статусы без кода и хэша", async () => {
    process.env.PLATFORM_ADMIN_IDS = oid;
    const { link, code } = await createLink({ actorUserId: oid, companyId: cidB });
    const tokenHash = (await prisma.planLink.findUniqueOrThrow({ where: { id: link.id } })).tokenHash;

    const adminList = await listPlanLinksForAdmin(oid);
    expect(adminList).toHaveLength(1);
    expect(adminList[0]).toMatchObject({ id: link.id, status: "pending", companyId: cidB });
    expect(JSON.stringify(adminList)).not.toContain(code);
    expect(JSON.stringify(adminList)).not.toContain(tokenHash);

    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });
    const adminTree = collectText(await AdminLinksPage({ searchParams: Promise.resolve({}) }));
    expect(adminTree).toContain("Активна");
    expect(adminTree).not.toContain(code);
    expect(adminTree).not.toContain(tokenHash);

    process.env.PLATFORM_ADMIN_IDS = "";
    const ownerTree = collectText(await TariffPage({ searchParams: Promise.resolve({}) }));
    expect(ownerTree).not.toContain("Активна");
    expect(ownerTree).not.toContain(code);
    expect(ownerTree).not.toContain("Ссылки активации тарифа");
  });

  it("не вошедшего отправляет на вход с возвратом, а после входа возвращает на /activate/<код>", async () => {
    const { code } = await createLink();
    await expect(
      ActivatePage({ params: Promise.resolve({ code }), searchParams: Promise.resolve({}) }),
    ).rejects.toThrow(`NEXT_REDIRECT:/login?next=${encodeURIComponent(`/activate/${code}`)}`);

    await prisma.user.update({ where: { id: oid }, data: { passwordHash: await bcrypt.hash("secret123", 4) } });
    const fd = new FormData();
    fd.set("phone", "1");
    fd.set("password", "secret123");
    fd.set("next", `/activate/${code}`);
    await expect(loginAction(fd)).rejects.toThrow(`NEXT_REDIRECT:/activate/${code}`);

    await signIn({ id: oid, companyId: cid, role: "owner", name: "owner-a" });
    const tree = collectText(await ActivatePage({ params: Promise.resolve({ code }), searchParams: Promise.resolve({}) }));
    expect(tree.includes("Активация тарифа по ссылке")).toBe(true);
    expect(tree.includes("Промо по ссылке")).toBe(true);
  });

  it("next на входе принимает только локальные пути с одним «/»: //host, https://, /\\ и пустое отбрасываются", async () => {
    await prisma.user.update({ where: { id: oid }, data: { passwordHash: await bcrypt.hash("secret123", 4) } });
    const attempt = async (next: string) => {
      const fd = new FormData();
      fd.set("phone", "1");
      fd.set("password", "secret123");
      fd.set("next", next);
      try {
        await loginAction(fd);
        return "OK";
      } catch (e) {
        return String((e as Error).message);
      }
    };

    const good = "/activate/abcdefghijklmnopqrstuvwxyz012345";
    expect(await attempt(good)).toBe(`NEXT_REDIRECT:${good}`);
    expect(await attempt("/tariff?company=abc")).toBe("NEXT_REDIRECT:/tariff?company=abc");
    for (const bad of ["//evil.example/path", "https://evil.example/path", "/\\evil.example", "/\\", ""]) {
      expect(await attempt(bad)).toBe("NEXT_REDIRECT:/dashboard");
    }
    cookieStore.delete("s");
    // На форме страницы нелокальный next вообще не попадает в скрытое поле.
    expect(hiddenNext(await LoginPage({ searchParams: Promise.resolve({ next: "//evil.example/path" }) }))).toBeUndefined();
    expect(hiddenNext(await LoginPage({ searchParams: Promise.resolve({ next: good }) }))).toBe(good);
  });

  it("ограничение неудачных попыток по IP и пользователю без утечки существования кода", async () => {
    const { code } = await createLink();
    for (let i = 0; i < 8; i++) {
      await expect(activate("not-a-real-link-code-000000000000000000000", { ip }))
        .rejects.toThrow(PLAN_LINK_INVALID_MESSAGE);
    }
    // Даже верный код после исчерпания лимита отклоняется тем же сообщением о переборе.
    await expect(activate(code, { ip })).rejects.toThrow(PLAN_LINK_TOO_MANY_MESSAGE);
    // Другой IP, но тот же пользователь тоже заблокирован.
    await expect(activate(code, { ip: "198.51.100.20" })).rejects.toThrow(PLAN_LINK_TOO_MANY_MESSAGE);
    expect(await prisma.planPayment.count({ where: { companyId: cid } })).toBe(0);
  });
});
