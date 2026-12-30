import { randomUUID } from "node:crypto";
import { Bot, InlineKeyboard, type Context } from "grammy";
import { prisma } from "../src/lib/db";
import { addMovement, AppError, DuplicateOperationError } from "../src/lib/movements";
import { BillingReadOnlyError } from "../src/lib/errors";
import { isPlanExpired } from "../src/lib/billing";
import { getAvailableStockMap } from "../src/lib/reservations";
import { notifyLowStockAfterMove } from "../src/lib/alerts";
import { appUrl, sendTelegram } from "../src/lib/telegram";
import { formatLocalDate, localDay, localMinutes, startOfLocalDay } from "../src/lib/time";
import {
  activateLink,
  activeUser,
  consumeBindCode,
  linksForTelegram,
  unlinkActive,
} from "../src/lib/telegram-links";
import { createLoginToken, loginUrl } from "../src/lib/login-tokens";
import { sendMonthlyReport } from "../src/lib/monthly-report";
import { movementReportTotals } from "../src/lib/reports";
import { periodTitle } from "../src/lib/report-schedule";
import { ROLE_LABEL } from "../src/lib/format";

// На Vercel этот модуль загружается и во время сборки, когда токена может ещё не быть.
// В рабочем окружении TELEGRAM_BOT_TOKEN задаётся в переменных проекта.
const token = process.env.TELEGRAM_BOT_TOKEN ?? "0:build-placeholder";
export const bot = new Bot(token);

export const botCommands = [
  { command: "start", description: "Начать работу / войти по коду" },
  { command: "stock", description: "Остатки склада" },
  { command: "in", description: "Приход материалов" },
  { command: "out", description: "Расход материалов" },
  { command: "find", description: "Найти товар по коду или названию" },
  { command: "whoami", description: "Текущий аккаунт и роль" },
  { command: "switch", description: "Сменить аккаунт" },
  { command: "cabinet", description: "Открыть кабинет по ссылке" },
  { command: "report", description: "Отправить месячный отчёт" },
  { command: "logout", description: "Выйти из текущего аккаунта" },
  { command: "cancel", description: "Отменить текущий выбор" },
];

type Lang = "ru" | "uz";
type MoveType = "IN" | "OUT";

// На Vercel нет общей памяти между запросами, поэтому состояние диалога
// храним в базе. userId защищает от продолжения ввода после смены аккаунта.
type St = {
  productId: string;
  orderId: string | null;
  step: "order" | "qty" | "search" | "find";
  type: MoveType;
  userId: string;
  // Ключ привязан к шагу ввода количества: один operationId на одну попытку
  // записать движение. Повтор сообщения/кнопки не создаёт дубль.
  operationId?: string;
};

async function getState(telegramId: string): Promise<St | undefined> {
  const row = await prisma.telegramState.findUnique({ where: { telegramId } });
  if (!row) return undefined;
  try {
    return JSON.parse(row.data) as St;
  } catch {
    return undefined;
  }
}

async function setState(telegramId: string, value: St) {
  const data = JSON.stringify(value);
  await prisma.telegramState.upsert({
    where: { telegramId },
    create: { telegramId, data },
    update: { data },
  });
}

async function clearState(telegramId: string) {
  await prisma.telegramState.deleteMany({ where: { telegramId } });
}

const ru = {
  stock: "Остатки",
  in: "Приход",
  out: "Расход",
  cancel: "Отмена",
  choose: "Выберите действие:",
  switchAccount: "Сменить аккаунт",
  logoutBtn: "Выйти",
  cabinet: "Кабинет",
  report: "Отчёт",
  cabinetOpen: "Открыть кабинет",
  cabinetSent: "Отправил ссылку на кабинет. Она действует 5 минут и открывается один раз.",
  cabinetEmpty: "Не удалось создать ссылку. Проверьте адрес приложения в настройках.",
  cabinetRate: "Слишком часто. Попробуйте позже.",
  whoamiTitle: "Текущий аккаунт",
  switchTitle: "Выберите аккаунт:",
  switchOne: "У вас один аккаунт. Чтобы добавить ещё, отправьте /start КОД.",
  switchDone: (name: string, company: string, role: string) => `Вы вошли как ${name}, компания «${company}», роль ${role}.`,
  loggedIn: (name: string, company: string, role: string) => `Вы вошли как ${name}, компания «${company}», роль ${role}.`,
  logoutDone: "Вы вышли из текущего аккаунта.",
  logoutRest: "Вы вышли. Другие аккаунты остались — выберите их командой /switch.",
  noAccounts: "Аккаунт не привязан. Отправьте /start КОД (код даёт владелец компании).",
  reportOnlyOwner: "Месячный отчёт может отправить только владелец компании.",
  reportSent: (period: string) => `Месячный отчёт за ${period} отправлен владельцам.`,
  reportEmpty: "Владельцы не подключили Telegram — отчёт некому отправить.",
  reportError: "Не удалось отправить отчёт. Попробуйте позже.",
  startHelp: "Отправьте: /start КОД (код даёт владелец компании).",
  codeBad: "Код не подходит или устарел. Попросите новый у владельца.",
  codeUsed: "Этот код уже использован.",
  linkExpired: "Код привязки устарел. Получите новый в настройках сайта.",
  tgBusy: "Этот Telegram уже привязан к другому аккаунту. Сначала отвяжите его в панели.",
  linked: (name: string, company: string) => `Готово, ${name}. Telegram привязан к компании «${company}».`,
  connected: (name: string, company: string) => `Готово, ${name}. Вы подключены к компании «${company}».`,
  hello: (name: string) => `Здравствуйте, ${name}!`,
  noAccess: "Нет доступа к этому действию. Обратитесь к владельцу компании.",
  empty: "Товаров пока нет. Добавьте их в веб-панели.",
  whatIn: "Что принимаете?",
  whatOut: "Что берёте?",
  productGone: "Товар не найден или перенесён в архив.",
  whichOrder: "На какой заказ?",
  noOrder: "Без заказа",
  qtyIn: "Сколько принимаете? Отправьте число.",
  qtyOut: "Сколько берёте? Отправьте число.",
  search: "🔍 Поиск по коду",
  searchPrompt: "Отправьте код или часть названия товара. Например: PR-060",
  searchEmpty: "Ничего не найдено. Проверьте код и отправьте ещё раз.",
  searchFound: (shown: number, total: number) =>
    total > shown ? `Найдено: ${total}. Показаны первые ${shown}. Уточните запрос:` : `Найдено: ${total}. Выберите товар:`,
  retry: "Отправьте целое число ещё раз или начните заново: /start",
  error: "Ошибка, попробуйте ещё раз.",
  startOver: "Начните заново: /start",
  stockTitle: "Остатки склада",
  min: "мин.",
  writtenIn: (qty: number, unit: string, low: boolean, min: number) =>
    `Принято. Теперь на складе: ${qty} ${unit}.${low ? `\n⚠️ Ниже минимума (${min} ${unit}). Владелец получит уведомление.` : ""}`,
  writtenOut: (qty: number, unit: string, low: boolean, min: number) =>
    `Записано. Осталось: ${qty} ${unit}.${low ? `\n⚠️ Ниже минимума (${min} ${unit}). Владелец получит уведомление.` : ""}`,
  reportTitle: "☀️ Утренняя сводка",
  reportProducts: "Товаров",
  reportLow: "ниже минимума",
  reportToday: "Сегодня",
  reportIn: "приходов",
  reportOut: "расходов",
  reportOrders: "Активных заказов",
  reportRestock: "Пора пополнить:",
  reportFine: "Все запасы в норме.",
  billingExpired:
    "Срок тарифа истёк. Бот работает в режиме «только просмотр»: доступны остатки и поиск товара. " +
    "Приход, расход и другие изменения заблокированы до продления тарифа. Для продления откройте раздел «Тариф» в веб-кабинете.",
};

type Dict = typeof ru;

const uz: Dict = {
  stock: "Qoldiqlar",
  in: "Qabul",
  out: "Chiqim",
  cancel: "Bekor qilish",
  choose: "Amalni tanlang:",
  switchAccount: "Akkauntni almashtirish",
  logoutBtn: "Chiqish",
  cabinet: "Kabinet",
  report: "Hisobot",
  cabinetOpen: "Kabinetni ochish",
  cabinetSent: "Kabinet havolasini yubordim. U 5 daqiqa amal qiladi va bir marta ochiladi.",
  cabinetEmpty: "Havola yaratilmadi. Ilova manzilini sozlamalarda tekshiring.",
  cabinetRate: "Juda tez-tez. Keyinroq urinib ko‘ring.",
  whoamiTitle: "Joriy akkaunt",
  switchTitle: "Akkauntni tanlang:",
  switchOne: "Sizda bitta akkaunt bor. Yana qo‘shish uchun /start KOD yuboring.",
  switchDone: (name: string, company: string, role: string) => `Siz ${name} sifatida kirdingiz, «${company}» kompaniyasi, rol: ${role}.`,
  loggedIn: (name: string, company: string, role: string) => `Siz ${name} sifatida kirdingiz, «${company}» kompaniyasi, rol: ${role}.`,
  logoutDone: "Joriy akkauntdan chiqdingiz.",
  logoutRest: "Chiqdingiz. Boshqa akkauntlar qoldi — ularni /switch bilan tanlang.",
  noAccounts: "Akkaunt ulanmagan. /start KOD yuboring (kodni kompaniya egasi beradi).",
  reportOnlyOwner: "Oylik hisobotni faqat kompaniya egasi yubora oladi.",
  reportSent: (period: string) => `${period} uchun oylik hisobot egalarga yuborildi.`,
  reportEmpty: "Egalar Telegramni ulamagan — hisobotni yuboradigan joy yo‘q.",
  reportError: "Hisobotni yuborib bo‘lmadi. Keyinroq urinib ko‘ring.",
  startHelp: "Yuboring: /start KOD (kodni kompaniya egasi beradi).",
  codeBad: "Kod mos emas yoki muddati o‘tgan. Egasidan yangisini so‘rang.",
  codeUsed: "Bu kod allaqachon ishlatilgan.",
  linkExpired: "Ulash kodi eskirgan. Saytdagi sozlamalardan yangisini oling.",
  tgBusy: "Bu Telegram boshqa akkauntga ulangan. Avval panelda uzing.",
  linked: (name, company) => `Tayyor, ${name}. Telegram «${company}» kompaniyasiga ulandi.`,
  connected: (name, company) => `Tayyor, ${name}. «${company}» kompaniyasiga ulandingiz.`,
  hello: (name) => `Assalomu alaykum, ${name}!`,
  noAccess: "Bu amalga ruxsat yo‘q. Kompaniya egasiga murojaat qiling.",
  empty: "Hozircha tovarlar yo‘q. Ularni veb-panelda qo‘shing.",
  whatIn: "Nima qabul qilasiz?",
  whatOut: "Nima olasiz?",
  productGone: "Tovar topilmadi yoki arxivga o‘tkazilgan.",
  whichOrder: "Qaysi buyurtmaga?",
  noOrder: "Buyurtmasiz",
  qtyIn: "Qancha qabul qilasiz? Raqam yuboring.",
  qtyOut: "Qancha olasiz? Raqam yuboring.",
  search: "🔍 Kod bo‘yicha qidirish",
  searchPrompt: "Tovar kodi yoki nomining bir qismini yuboring. Masalan: PR-060",
  searchEmpty: "Hech narsa topilmadi. Kodni tekshirib, yana yuboring.",
  searchFound: (shown: number, total: number) =>
    total > shown ? `Topildi: ${total}. Birinchi ${shown} ko‘rsatildi. So‘rovni aniqlang:` : `Topildi: ${total}. Tovarni tanlang:`,
  retry: "Butun sonni yana yuboring yoki qaytadan boshlang: /start",
  error: "Xatolik, yana urinib ko‘ring.",
  startOver: "Qaytadan boshlang: /start",
  stockTitle: "Ombor qoldiqlari",
  min: "min.",
  writtenIn: (qty, unit, low, min) =>
    `Qabul qilindi. Omborda: ${qty} ${unit}.${low ? `\n⚠️ Minimaldan kam (${min} ${unit}). Egasi xabar oladi.` : ""}`,
  writtenOut: (qty, unit, low, min) =>
    `Yozildi. Qoldi: ${qty} ${unit}.${low ? `\n⚠️ Minimaldan kam (${min} ${unit}). Egasi xabar oladi.` : ""}`,
  reportTitle: "☀️ Ertalabki hisobot",
  reportProducts: "Tovarlar",
  reportLow: "minimaldan kam",
  reportToday: "Bugun",
  reportIn: "qabul",
  reportOut: "chiqim",
  reportOrders: "Faol buyurtmalar",
  reportRestock: "Zaxirani to‘ldiring:",
  reportFine: "Barcha zaxiralar joyida.",
  billingExpired:
    "Tarif muddati tugadi. Bot «faqat ko‘rish» rejimida ishlaydi: qoldiqlar va tovar qidiruvi ochiq. " +
    "Kirim, chiqim va boshqa o‘zgarishlar tarif uzaytguncha bloklangan. Uzaytirish uchun veb-kabinetdagi «Tarif» bo‘limini oching.",
};

const S: Record<Lang, Dict> = { ru, uz };

const langOf = (user: { company: { language: string } }): Lang =>
  user.company.language === "uz" ? "uz" : "ru";

const ROLE_UZ: Record<string, string> = {
  owner: "Egasi",
  warehouse: "Omborchi",
  manager: "Menejer",
  production: "Ishlab chiqarish",
};

const roleName = (lang: Lang, role: string) =>
  lang === "uz" ? (ROLE_UZ[role] ?? role) : (ROLE_LABEL[role] ?? role);

// Аккаунт, под которым Telegram работает прямо сейчас.
const userOf = (id: number) => activeUser(id);

// Все аккаунты, привязанные к этому Telegram.
const accountsOf = (id: number) => linksForTelegram(String(id));

const whoamiText = (lang: Lang, user: { name: string; role: string; company: { name: string } }) =>
  [
    S[lang].whoamiTitle,
    `${user.name}`,
    `${user.company.name} · ${roleName(lang, user.role)}`,
  ].join("\n");

const canReceive = (role: string) => role === "owner" || role === "warehouse";
const canIssue = (role: string) => ["owner", "warehouse", "production", "manager"].includes(role);

const cut = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function menu(lang: Lang, readOnly = false) {
  const s = S[lang];
  const kb = new InlineKeyboard().text(s.stock, "m:stock").row();
  if (!readOnly) kb.text(s.in, "m:in").text(s.out, "m:out").row();
  return kb
    .text(s.search, "m:find").row()
    .text(s.cabinet, "m:cabinet").row()
    .text(s.switchAccount, "acc:list")
    .text(s.logoutBtn, "acc:logout");
}

const isReadOnlyCompany = (user: NonNullable<Awaited<ReturnType<typeof userOf>>>) =>
  isPlanExpired(user.company.paidUntil);

const mainMenu = (ctx: Context, text: string, lang: Lang, readOnly = false) =>
  ctx.reply(text, { reply_markup: menu(lang, readOnly) });

async function denyExpiredWrite(ctx: Context, user: NonNullable<Awaited<ReturnType<typeof userOf>>>) {
  if (!isReadOnlyCompany(user)) return false;
  if (ctx.from) await clearState(String(ctx.from.id));
  await ctx.reply(S[langOf(user)].billingExpired, { reply_markup: menu(langOf(user), true) });
  return true;
}

const PAGE = 8;

async function sendProducts(ctx: Context, user: NonNullable<Awaited<ReturnType<typeof userOf>>>, type: MoveType, page = 0) {
  const lang = langOf(user);
  const s = S[lang];
  if (await denyExpiredWrite(ctx, user)) return;
  const where = { companyId: user.companyId, isArchived: false };
  const total = await prisma.product.count({ where });
  if (total === 0) return mainMenu(ctx, s.empty, lang);

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const current = Math.min(Math.max(0, page), pages - 1);
  const products = await prisma.product.findMany({
    where,
    include: { stock: true },
    orderBy: { name: "asc" },
    skip: current * PAGE,
    take: PAGE,
  });

  const kb = new InlineKeyboard();
  for (const product of products) {
    kb.text(cut(`${product.name} — ${product.stock?.quantity ?? 0} ${product.unit}`), `p:${type.toLowerCase()}:${product.id}`).row();
  }
  if (pages > 1) {
    if (current > 0) kb.text("◀", `pg:${type.toLowerCase()}:${current - 1}`);
    kb.text(`${current + 1}/${pages}`, "noop");
    if (current < pages - 1) kb.text("▶", `pg:${type.toLowerCase()}:${current + 1}`);
    kb.row();
  }
  kb.text(s.search, `s:${type.toLowerCase()}`).row();
  kb.text(s.cancel, "m:cancel");

  return ctx.reply(type === "IN" ? s.whatIn : s.whatOut, { reply_markup: kb });
}

// Поиск товара по коду или названию. Код сравниваем без пробелов и дефисов,
// чтобы «pr060», «PR-060» и «PR 060» находили один и тот же товар.
const normalizeCode = (value: string) => value.toLowerCase().replace(/[^0-9a-zа-яё]+/g, "");

function matchProducts<T extends { name: string; code: string | null }>(products: T[], query: string) {
  const key = normalizeCode(query);
  if (!key) return { matches: [] as { product: T; rank: number }[], total: 0 };

  const rows = products
    .map((product) => {
      const code = normalizeCode(product.code ?? "");
      const name = normalizeCode(product.name);
      let rank = 3;
      if (code && code === key) rank = 0;
      else if (code.startsWith(key)) rank = 1;
      else if (code.includes(key)) rank = 2;
      else if (!name.includes(key)) rank = 4;
      return { product, rank };
    })
    .filter((row) => row.rank < 4)
    .sort((a, b) => a.rank - b.rank || a.product.name.localeCompare(b.product.name, "ru"));

  return { matches: rows.slice(0, PAGE), total: rows.length };
}

async function companyProducts(companyId: string) {
  return prisma.product.findMany({
    where: { companyId, isArchived: false },
    include: { stock: true },
    orderBy: { name: "asc" },
  });
}

async function showSearchResults(
  ctx: Context,
  user: NonNullable<Awaited<ReturnType<typeof userOf>>>,
  type: MoveType,
  query: string,
) {
  const lang = langOf(user);
  const s = S[lang];
  if (!normalizeCode(query)) {
    return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
  }

  const { matches, total } = matchProducts(await companyProducts(user.companyId), query);
  const kb = new InlineKeyboard();
  for (const { product } of matches) {
    const qty = product.stock?.quantity ?? 0;
    const label = `${product.code ? `${product.code} · ` : ""}${product.name} — ${qty} ${product.unit}`;
    kb.text(cut(label, 62), `p:${type.toLowerCase()}:${product.id}`).row();
  }
  kb.text(s.search, `s:${type.toLowerCase()}`).row();
  kb.text(s.cancel, "m:cancel");

  if (matches.length === 0) {
    return ctx.reply(`${s.searchEmpty}\n\n${s.searchPrompt}`, { reply_markup: kb });
  }
  return ctx.reply(s.searchFound(matches.length, total), { reply_markup: kb });
}

// Поиск из главного меню: показываем карточку товара, а действие выберет пользователь.
async function showFindResults(
  ctx: Context,
  user: NonNullable<Awaited<ReturnType<typeof userOf>>>,
  query: string,
) {
  const lang = langOf(user);
  const s = S[lang];
  if (!normalizeCode(query)) {
    return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
  }

  const { matches, total } = matchProducts(await companyProducts(user.companyId), query);
  const kb = new InlineKeyboard();
  for (const { product } of matches) {
    const qty = product.stock?.quantity ?? 0;
    const label = `${product.code ? `${product.code} · ` : ""}${product.name} — ${qty} ${product.unit}`;
    kb.text(cut(label, 62), `f:${product.id}`).row();
  }
  kb.text(s.cancel, "m:cancel");

  if (matches.length === 0) {
    return ctx.reply(`${s.searchEmpty}\n\n${s.searchPrompt}`, { reply_markup: kb });
  }
  return ctx.reply(s.searchFound(matches.length, total), { reply_markup: kb });
}

function splitLines(lines: string[], max = 3600) {
  const chunks: string[] = [];
  let current = "";
  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length > max) {
      if (current) chunks.push(current);
      current = line;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function editOrReply(
  ctx: Context,
  text: string,
  keyboard: InlineKeyboard | undefined,
  edit: boolean,
) {
  if (!edit) return ctx.reply(text, keyboard ? { reply_markup: keyboard } : undefined);
  try {
    return await ctx.editMessageText(text, { reply_markup: keyboard });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    // Нажатие той же кнопки часто даёт одинаковый текст/клавиатуру.
    if (msg.includes("message is not modified")) return "not_modified";
    throw error;
  }
}

async function sendStock(ctx: Context, user: NonNullable<Awaited<ReturnType<typeof userOf>>>, edit = false) {
  const lang = langOf(user);
  const s = S[lang];
  const products = await prisma.product.findMany({
    where: { companyId: user.companyId, isArchived: false },
    include: { stock: true },
    orderBy: { name: "asc" },
  });
  const readOnly = isReadOnlyCompany(user);
  if (products.length === 0) {
    if (edit) return editOrReply(ctx, s.empty, menu(lang, readOnly), true);
    return mainMenu(ctx, s.empty, lang, readOnly);
  }

  const availableMap = await getAvailableStockMap(user.companyId, products.map((p) => p.id));
  const free = lang === "ru" ? "свободно" : "bo'sh";
  const rows = products
    .map((p) => {
      const qty = p.stock?.quantity ?? 0;
      const stock = availableMap.get(p.id);
      const reserved = stock?.reserved ?? 0;
      const available = stock?.available ?? qty;
      const low = p.minStock > 0 && qty <= p.minStock;
      return {
        low,
        name: p.name,
        line: `${low ? "⚠️ " : ""}${p.name}: ${qty} ${p.unit}` +
          (reserved > 0 ? ` (${free}: ${available})` : "") +
          (p.minStock > 0 ? ` (${s.min} ${p.minStock})` : ""),
      };
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name, "ru"));

  const chunks = splitLines(rows.map((row) => row.line));
  for (let i = 0; i < chunks.length; i += 1) {
    const text = i === 0 ? `${s.stockTitle} · ${products.length}\n\n${chunks[i]}` : chunks[i];
    const keyboard = i === chunks.length - 1 ? menu(lang, readOnly) : undefined;
    if (edit && i === 0) {
      const res = await editOrReply(ctx, text, keyboard, true);
      if (res === "not_modified") return "not_modified";
    } else {
      await ctx.reply(text, keyboard ? { reply_markup: keyboard } : undefined);
    }
  }
}

function askQuantity(ctx: Context, lang: Lang, type: MoveType) {
  const s = S[lang];
  return ctx.reply(type === "IN" ? s.qtyIn : s.qtyOut, {
    reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel"),
  });
}

async function sendAccountList(
  ctx: Context,
  accounts: Awaited<ReturnType<typeof accountsOf>>,
  lang: Lang,
) {
  const s = S[lang];
  if (accounts.length === 0) return ctx.reply(s.noAccounts);
  if (accounts.length === 1 && accounts[0].isActive) return ctx.reply(s.switchOne);

  const kb = new InlineKeyboard();
  for (const link of accounts) {
    const label = `${link.user.company.name} · ${roleName(lang, link.user.role)}${link.isActive ? " ✓" : ""}`;
    kb.text(cut(label, 62), `acc:${link.user.id}`).row();
  }
  kb.text(s.cancel, "m:cancel");
  return ctx.reply(s.switchTitle, { reply_markup: kb });
}

async function sendCabinet(ctx: Context, user: NonNullable<Awaited<ReturnType<typeof userOf>>>) {
  const lang = langOf(user);
  const s = S[lang];
  let url = "";
  try {
    const { token } = await createLoginToken(user.id, { redirectTo: "/dashboard" });
    url = loginUrl(token);
  } catch (error) {
    if (error instanceof AppError) return ctx.reply(s.cabinetRate);
    console.error("Не удалось создать ссылку входа:", error);
    return ctx.reply(s.cabinetEmpty);
  }
  if (!url) return ctx.reply(s.cabinetEmpty);
  return ctx.reply(s.cabinetSent, {
    reply_markup: new InlineKeyboard().url(s.cabinetOpen, url),
  });
}

async function logoutActive(ctx: Context) {
  if (!ctx.from) return;
  const user = await userOf(ctx.from.id);
  const lang = user ? langOf(user) : "ru";
  const rest = await unlinkActive(ctx.from.id);
  await clearState(String(ctx.from.id));
  if (rest > 0) {
    await ctx.reply(S[lang].logoutRest);
    return sendAccountList(ctx, await accountsOf(ctx.from.id), lang);
  }
  return ctx.reply(`${S[lang].logoutDone}\n\n${S[lang].startHelp}`);
}

bot.command("start", async (ctx) => {
  if (!ctx.from) return;
  const tgId = String(ctx.from.id);
  await clearState(tgId);
  const code = String(ctx.match ?? "").trim().toLowerCase();

  if (code) {
    // 1) Код привязки Telegram к уже существующему аккаунту.
    const bound = await consumeBindCode(code);
    if (bound) {
      const user = await activateLink(ctx.from.id, bound.id);
      if (!user) return ctx.reply(S.ru.codeBad);
      const lang = langOf(user);
      return mainMenu(ctx, S[lang].loggedIn(user.name, user.company.name, roleName(lang, user.role)), lang, isReadOnlyCompany(user));
    }

    // 2) Обычное приглашение нового сотрудника.
    const invitation = await prisma.invitation.findUnique({ where: { code } });
    if (!invitation || invitation.usedAt || invitation.expiresAt < new Date()) {
      return ctx.reply(S.ru.codeBad);
    }
    const company = await prisma.company.findUnique({
      where: { id: invitation.companyId },
      select: { language: true },
    });
    const lang: Lang = company?.language === "uz" ? "uz" : "ru";

    const created = await prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) return null;
      return tx.user.create({
        data: {
          companyId: invitation.companyId,
          name: invitation.name,
          role: invitation.role,
        },
        include: { company: true },
      });
    });
    if (!created) return ctx.reply(S[lang].codeUsed);

    const user = await activateLink(ctx.from.id, created.id);
    if (!user) return ctx.reply(S[lang].codeBad);
    return mainMenu(ctx, S[lang].loggedIn(user.name, user.company.name, roleName(lang, user.role)), lang, isReadOnlyCompany(user));
  }

  const known = await userOf(ctx.from.id);
  if (known) {
    const lang = langOf(known);
    return mainMenu(ctx, whoamiText(lang, known), lang, isReadOnlyCompany(known));
  }

  const accounts = await accountsOf(ctx.from.id);
  if (accounts.length > 0) return sendAccountList(ctx, accounts, langOf(accounts[0].user));
  return ctx.reply(S.ru.startHelp);
});

bot.command(["menu", "help"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  return mainMenu(ctx, S[lang].choose, lang, isReadOnlyCompany(user));
});

bot.command(["stock", "ostatki", "qoldiq"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  return sendStock(ctx, user);
});

bot.command(["in", "prihod", "qabul"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  if (await denyExpiredWrite(ctx, user)) return;
  if (!canReceive(user.role)) return ctx.reply(S[langOf(user)].noAccess);
  return sendProducts(ctx, user, "IN");
});

bot.command(["out", "rashod", "chiqim"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  if (await denyExpiredWrite(ctx, user)) return;
  if (!canIssue(user.role)) return ctx.reply(S[langOf(user)].noAccess);
  return sendProducts(ctx, user, "OUT");
});

bot.command(["find", "code", "kod", "qidir"], async (ctx) => {
  if (!ctx.from) return;
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  const query = String(ctx.match ?? "").trim();
  if (query) return showFindResults(ctx, user, query);
  await setState(String(ctx.from.id), {
    productId: "",
    orderId: null,
    step: "find",
    type: canReceive(user.role) ? "IN" : "OUT",
    userId: user.id,
  });
  return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
});

bot.command(["cancel", "otmena", "bekor"], async (ctx) => {
  if (ctx.from) await clearState(String(ctx.from.id));
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  return mainMenu(ctx, S[lang].choose, lang, isReadOnlyCompany(user));
});

bot.command(["whoami", "account", "akkaunt"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  return mainMenu(ctx, whoamiText(lang, user), lang, isReadOnlyCompany(user));
});

bot.command(["switch", "almashtirish"], async (ctx) => {
  if (!ctx.from) return;
  const accounts = await accountsOf(ctx.from.id);
  const current = await userOf(ctx.from.id);
  const lang = current ? langOf(current) : accounts[0] ? langOf(accounts[0].user) : "ru";
  return sendAccountList(ctx, accounts, lang);
});

bot.command(["logout", "chiqish"], async (ctx) => {
  return logoutActive(ctx);
});

bot.command(["cabinet", "kabinet"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  return sendCabinet(ctx, user);
});

bot.command(["report", "hisobot"], async (ctx) => {
  if (!ctx.from) return;
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  if (user.role !== "owner") return ctx.reply(s.reportOnlyOwner);
  try {
    const result = await sendMonthlyReport(user.companyId, { manual: true });
    if (!result.ok) return ctx.reply(s.reportError);
    if (result.recipients === 0) return ctx.reply(s.reportEmpty);
    return ctx.reply(s.reportSent(periodTitle(result.period)));
  } catch (error) {
    console.error("Не удалось отправить отчёт вручную:", error);
    return ctx.reply(s.reportError);
  }
});

bot.callbackQuery("noop", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
});

bot.callbackQuery("m:cancel", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  await clearState(String(ctx.from.id));
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  return mainMenu(ctx, S[lang].choose, lang, isReadOnlyCompany(user));
});

bot.callbackQuery("m:stock", async (ctx) => {
  const user = await userOf(ctx.from.id);
  if (!user) {
    await ctx.answerCallbackQuery().catch(() => undefined);
    return ctx.reply(S.ru.startHelp);
  }
  const res = await sendStock(ctx, user, true);
  if (res === "not_modified") {
    const note = langOf(user) === "uz" ? "Qoldiqlar dolzarb" : "Остатки актуальны";
    await ctx.answerCallbackQuery({ text: note }).catch(() => undefined);
    return;
  }
  await ctx.answerCallbackQuery().catch(() => undefined);
});

bot.callbackQuery("m:in", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  if (await denyExpiredWrite(ctx, user)) return;
  if (!canReceive(user.role)) return ctx.reply(S[langOf(user)].noAccess);
  return sendProducts(ctx, user, "IN");
});

bot.callbackQuery("m:out", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  if (await denyExpiredWrite(ctx, user)) return;
  if (!canIssue(user.role)) return ctx.reply(S[langOf(user)].noAccess);
  return sendProducts(ctx, user, "OUT");
});

bot.callbackQuery("m:find", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  await setState(String(ctx.from.id), {
    productId: "",
    orderId: null,
    step: "find",
    type: canReceive(user.role) ? "IN" : "OUT",
    userId: user.id,
  });
  return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
});

bot.callbackQuery("m:cabinet", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  return sendCabinet(ctx, user);
});

bot.callbackQuery("acc:list", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const accounts = await accountsOf(ctx.from.id);
  const current = await userOf(ctx.from.id);
  const lang = current ? langOf(current) : accounts[0] ? langOf(accounts[0].user) : "ru";
  return sendAccountList(ctx, accounts, lang);
});

bot.callbackQuery("acc:logout", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  return logoutActive(ctx);
});

bot.callbackQuery(/^acc:(?!list$|logout$)(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  if (!ctx.from) return;
  const userId = ctx.match[1];
  // Переключиться можно только на аккаунт, привязанный к этому Telegram.
  const link = await prisma.telegramLink.findUnique({
    where: { telegramId_userId: { telegramId: String(ctx.from.id), userId } },
    include: { user: { include: { company: true } } },
  });
  if (!link) return ctx.reply(S.ru.noAccounts);
  await clearState(String(ctx.from.id));
  const user = await activateLink(ctx.from.id, userId);
  if (!user) return ctx.reply(S.ru.noAccounts);
  const lang = langOf(user);
  return mainMenu(
    ctx,
    S[lang].switchDone(user.name, user.company.name, roleName(lang, user.role)),
    lang,
    isReadOnlyCompany(user),
  );
});

bot.callbackQuery(/^f:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  const product = await prisma.product.findFirst({
    where: { id: ctx.match[1], companyId: user.companyId, isArchived: false },
    include: { stock: true },
  });
  if (!product) return ctx.reply(s.productGone);

  const qty = product.stock?.quantity ?? 0;
  const lines = [
    `${product.name}${product.code ? ` · ${product.code}` : ""}`,
    `${qty} ${product.unit}${product.minStock > 0 ? ` · ${s.min} ${product.minStock}` : ""}`,
  ];
  const readOnly = isReadOnlyCompany(user);
  const kb = new InlineKeyboard();
  if (!readOnly && canReceive(user.role)) kb.text(`📥 ${s.in}`, `p:in:${product.id}`);
  if (!readOnly && canIssue(user.role)) kb.text(`📤 ${s.out}`, `p:out:${product.id}`);
  if (!readOnly) kb.row();
  kb.text(s.cancel, "m:cancel");
  return ctx.reply(lines.join("\n"), { reply_markup: kb });
});

bot.callbackQuery(/^s:(in|out)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  const type: MoveType = ctx.match[1] === "in" ? "IN" : "OUT";
  if (await denyExpiredWrite(ctx, user)) return;
  if ((type === "IN" && !canReceive(user.role)) || (type === "OUT" && !canIssue(user.role))) {
    return ctx.reply(s.noAccess);
  }
  await setState(String(ctx.from.id), { productId: "", orderId: null, step: "search", type, userId: user.id });
  return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
});

bot.callbackQuery(/^pg:(in|out):(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const type: MoveType = ctx.match[1] === "in" ? "IN" : "OUT";
  if (await denyExpiredWrite(ctx, user)) return;
  if ((type === "IN" && !canReceive(user.role)) || (type === "OUT" && !canIssue(user.role))) {
    return ctx.reply(S[langOf(user)].noAccess);
  }
  return sendProducts(ctx, user, type, Number(ctx.match[2]));
});

bot.callbackQuery(/^p:(in|out):(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  const type: MoveType = ctx.match[1] === "in" ? "IN" : "OUT";
  if (await denyExpiredWrite(ctx, user)) return;
  if ((type === "IN" && !canReceive(user.role)) || (type === "OUT" && !canIssue(user.role))) {
    return ctx.reply(s.noAccess);
  }

  const product = await prisma.product.findFirst({
    where: { id: ctx.match[2], companyId: user.companyId, isArchived: false },
    select: { id: true },
  });
  if (!product) return ctx.reply(s.productGone);

  if (type === "IN") {
    await setState(String(ctx.from.id), {
      productId: product.id, orderId: null, step: "qty", type, userId: user.id,
      operationId: `bot:${randomUUID()}`,
    });
    return askQuantity(ctx, lang, type);
  }

  const orders = await prisma.order.findMany({
    where: { companyId: user.companyId, status: { in: ["in_work", "ready"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  await setState(String(ctx.from.id), { productId: product.id, orderId: null, step: "order", type, userId: user.id });
  const kb = new InlineKeyboard();
  for (const order of orders) {
    kb.text(cut(`№${order.number} — ${order.clientName}`), `o:${order.id}`).row();
  }
  kb.text(s.noOrder, "o:-").row();
  kb.text(s.cancel, "m:cancel");
  return ctx.reply(s.whichOrder, { reply_markup: kb });
});

bot.callbackQuery(/^o:(.+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  if (await denyExpiredWrite(ctx, user)) return;
  const st = await getState(String(ctx.from.id));
  if (!st || st.step !== "order") return ctx.reply(S[lang].startOver);

  if (ctx.match[1] === "-") {
    st.orderId = null;
  } else {
    const order = await prisma.order.findFirst({
      where: { id: ctx.match[1], companyId: user.companyId, status: { in: ["in_work", "ready"] } },
      select: { id: true },
    });
    if (!order) return ctx.reply(S[lang].productGone);
    st.orderId = order.id;
  }
  st.step = "qty";
  // Новый шаг ввода количества = новая операция. Повтор этого же callback
  // не меняет ключ: он останется привязан к шагу, который создаёт движение.
  st.operationId = `bot:${randomUUID()}`;
  await setState(String(ctx.from.id), st);
  return askQuantity(ctx, lang, st.type);
});

bot.on("message:text", async (ctx) => {
  if (!ctx.from) return;
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  const text = ctx.message.text.trim();
  const st = await getState(String(ctx.from.id));
  if (!st) {
    // Свободный текст в меню считаем поиском по коду или названию.
    if (text.length >= 2) return showFindResults(ctx, user, text);
    return mainMenu(ctx, s.choose, lang, isReadOnlyCompany(user));
  }

  if (st.step === "find") {
    return showFindResults(ctx, user, text);
  }

  // Аккаунт сменился: старое состояние к нему не относится.
  if (st.userId !== user.id) {
    await clearState(String(ctx.from.id));
    return mainMenu(ctx, S[lang].startOver, lang, isReadOnlyCompany(user));
  }

  // Срок тарифа истёк: никаких вводов количества/поиска движения из старого состояния.
  if (await denyExpiredWrite(ctx, user)) return;

  if ((st.type === "IN" && !canReceive(user.role)) || (st.type === "OUT" && !canIssue(user.role))) {
    await clearState(String(ctx.from.id));
    return ctx.reply(s.noAccess);
  }

  // В режиме поиска текст — это код или часть названия, а не количество.
  if (st.step === "search") {
    return showSearchResults(ctx, user, st.type, text);
  }
  if (st.step !== "qty") return mainMenu(ctx, s.choose, lang);

  const quantity = Number(text.replace(",", "."));
  try {
    await addMovement({
      companyId: user.companyId,
      userId: user.id,
      productId: st.productId,
      type: st.type,
      quantity,
      orderId: st.orderId,
      source: "bot",
      // Ключ берём из состояния шага: повторная доставка того же
      // сообщения/кнопки не создаёт вторую запись; новая операция = новый ключ.
      operationId: st.operationId ?? null,
    });
  } catch (error) {
    if (error instanceof DuplicateOperationError) {
      // Движение уже учтено (повтор сообщения/повторная доставка) — сбрасываем
      // шаг, чтобы старый operationId не конфликтовал со следующим вводом.
      await clearState(String(ctx.from.id));
      return ctx.reply("Операция уже записана / Operatsiya allaqachon yozilgan");
    }
    if (error instanceof BillingReadOnlyError) {
      await clearState(String(ctx.from.id));
      return mainMenu(ctx, s.billingExpired, lang, true);
    }
    if (error instanceof AppError) return ctx.reply(`${error.message}. ${s.retry}`);
    console.error("Ошибка движения в боте:", error);
    return ctx.reply(s.error);
  }

  await clearState(String(ctx.from.id));
  const product = await prisma.product.findFirst({
    where: { id: st.productId, companyId: user.companyId },
    include: { stock: true },
  });
  await notifyLowStockAfterMove({
    companyId: user.companyId,
    productId: st.productId,
    type: st.type,
    quantity,
    actorId: user.id,
  });

  const qty = product?.stock?.quantity ?? 0;
  const low = Boolean(product && product.minStock > 0 && qty <= product.minStock);
  const replyText =
    st.type === "IN"
      ? s.writtenIn(qty, product?.unit ?? "", low, product?.minStock ?? 0)
      : s.writtenOut(qty, product?.unit ?? "", low, product?.minStock ?? 0);
  return mainMenu(ctx, replyText, lang);
});

// ---------- утренняя сводка ----------

let reporting = false;

export async function runMorningReports() {
  // Защита от наложения: следующая проверка не стартует, пока идёт предыдущая.
  if (reporting) return;
  reporting = true;
  try {
    await deliverMorningReports();
  } catch (error) {
    console.error("Не удалось отправить утреннюю сводку:", error);
  } finally {
    reporting = false;
  }
}

export async function deliverMorningReports() {
  const now = new Date();
  const timezone = process.env.APP_TIMEZONE || process.env.TZ || "Asia/Tashkent";
  const today = localDay(now, timezone);
  const minutes = localMinutes(now, timezone);

  const companies = await prisma.company.findMany({
    where: { morningReport: true },
    include: {
      users: {
        where: { role: "owner" },
        select: { telegramLinks: { where: { isActive: true }, select: { telegramId: true } } },
      },
    },
  });

  for (const company of companies) {
    const recipients = company.users.flatMap((owner) =>
      owner.telegramLinks.map((link) => link.telegramId),
    );
    if (recipients.length === 0) continue;
    const [hours, mins] = (company.reportTime || "09:00").split(":").map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) continue;
    if (minutes < hours * 60 + mins) continue;
    if (company.lastReportAt && localDay(company.lastReportAt, timezone) === today) continue;

    const start = startOfLocalDay(now, timezone);
    const [products, activeOrders, todayMoves] = await Promise.all([
      prisma.product.findMany({
        where: { companyId: company.id, isArchived: false },
        include: { stock: true },
        orderBy: { name: "asc" },
      }),
      prisma.order.count({
        where: { companyId: company.id, status: { in: ["in_work", "ready"] } },
      }),
      prisma.movement.findMany({
        where: { companyId: company.id, createdAt: { gte: start } },
        select: { type: true, kind: true, quantity: true, returnOfId: true },
      }),
    ]);

    const low = products.filter((p) => p.minStock > 0 && (p.stock?.quantity ?? 0) <= p.minStock);
    const totals = movementReportTotals(todayMoves as any);
    const incoming = totals.incomeCount;
    const outgoing = totals.expenseQty;
    const lang: Lang = company.language === "uz" ? "uz" : "ru";
    const s = S[lang];

    const lines = [
      `${s.reportTitle} · ${company.name}`,
      formatLocalDate(now, lang, timezone),
      "",
      `${s.reportProducts}: ${products.length}, ${s.reportLow}: ${low.length}`,
      `${s.reportToday}: ${incoming} ${s.reportIn}, ${outgoing} ${s.reportOut}`,
      `${s.reportOrders}: ${activeOrders}`,
      "",
      low.length
        ? `${s.reportRestock}\n${low
            .slice(0, 6)
            .map((p) => `• ${p.name}: ${p.stock?.quantity ?? 0} ${p.unit} (${s.min} ${p.minStock})`)
            .join("\n")}`
        : s.reportFine,
    ];

    const explicit = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
    const domain = process.env.DOMAIN;
    const site = explicit
      ? explicit.replace(/\/+$/, "")
      : vercel
        ? `https://${vercel.replace(/\/+$/, "")}`
        : domain
          ? domain.startsWith("http")
            ? domain
            : `https://${domain}`
          : "";
    if (site) lines.push("", site);

    const text = lines.join("\n");
    const sent = await Promise.all(recipients.map((chatId) => sendTelegram(chatId, text)));
    if (sent.some(Boolean)) {
      await prisma.company.update({ where: { id: company.id }, data: { lastReportAt: now } });
    }
  }
}

bot.catch((error) => console.error("Ошибка бота:", error.error));
