import { Bot, InlineKeyboard, type Context } from "grammy";
import { prisma } from "../src/lib/db";
import { addMovement, AppError } from "../src/lib/movements";
import { notifyLowStockAfterMove } from "../src/lib/alerts";
import { sendTelegram } from "../src/lib/telegram";
import { formatLocalDate, localDay, localMinutes, startOfLocalDay } from "../src/lib/time";

// На Vercel этот модуль загружается и во время сборки, когда токена может ещё не быть.
// В рабочем окружении TELEGRAM_BOT_TOKEN задаётся в переменных проекта.
const token = process.env.TELEGRAM_BOT_TOKEN ?? "0:build-placeholder";
export const bot = new Bot(token);

export const botCommands = [
  { command: "start", description: "Начать работу / привязка по коду" },
  { command: "stock", description: "Остатки склада" },
  { command: "in", description: "Приход материалов" },
  { command: "out", description: "Расход материалов" },
  { command: "find", description: "Найти товар по коду или названию" },
  { command: "cancel", description: "Отменить текущий выбор" },
];

type Lang = "ru" | "uz";
type MoveType = "IN" | "OUT";

// На Vercel нет общей памяти между запросами, поэтому состояние диалога
// храним в базе. Так выбор товара и ввод количества не теряются.
type St = { productId: string; orderId: string | null; step: "order" | "qty" | "search" | "find"; type: MoveType };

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
};

type Dict = typeof ru;

const uz: Dict = {
  stock: "Qoldiqlar",
  in: "Qabul",
  out: "Chiqim",
  cancel: "Bekor qilish",
  choose: "Amalni tanlang:",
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
};

const S: Record<Lang, Dict> = { ru, uz };

const langOf = (user: { company: { language: string } }): Lang =>
  user.company.language === "uz" ? "uz" : "ru";

const userOf = (id: number) =>
  prisma.user.findUnique({ where: { telegramId: String(id) }, include: { company: true } });

const canReceive = (role: string) => role === "owner" || role === "warehouse";
const canIssue = (role: string) => ["owner", "warehouse", "production", "manager"].includes(role);

const cut = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function menu(lang: Lang) {
  const s = S[lang];
  return new InlineKeyboard()
    .text(s.stock, "m:stock").row()
    .text(s.in, "m:in")
    .text(s.out, "m:out").row()
    .text(s.search, "m:find");
}

const mainMenu = (ctx: Context, text: string, lang: Lang) =>
  ctx.reply(text, { reply_markup: menu(lang) });

const PAGE = 8;

async function sendProducts(ctx: Context, user: NonNullable<Awaited<ReturnType<typeof userOf>>>, type: MoveType, page = 0) {
  const lang = langOf(user);
  const s = S[lang];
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

async function sendStock(ctx: Context, user: NonNullable<Awaited<ReturnType<typeof userOf>>>, edit = false) {
  const lang = langOf(user);
  const s = S[lang];
  const products = await prisma.product.findMany({
    where: { companyId: user.companyId, isArchived: false },
    include: { stock: true },
    orderBy: { name: "asc" },
  });
  if (products.length === 0) {
    if (edit) return ctx.editMessageText(s.empty, { reply_markup: menu(lang) });
    return mainMenu(ctx, s.empty, lang);
  }

  const rows = products
    .map((p) => {
      const qty = p.stock?.quantity ?? 0;
      const low = p.minStock > 0 && qty <= p.minStock;
      return {
        low,
        name: p.name,
        line: `${low ? "⚠️ " : ""}${p.name}: ${qty} ${p.unit}${p.minStock > 0 ? ` (${s.min} ${p.minStock})` : ""}`,
      };
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name, "ru"));

  const chunks = splitLines(rows.map((row) => row.line));
  for (let i = 0; i < chunks.length; i += 1) {
    const text = i === 0 ? `${s.stockTitle} · ${products.length}\n\n${chunks[i]}` : chunks[i];
    const keyboard = i === chunks.length - 1 ? menu(lang) : undefined;
    if (edit && i === 0) await ctx.editMessageText(text, { reply_markup: keyboard });
    else await ctx.reply(text, keyboard ? { reply_markup: keyboard } : undefined);
  }
}

function askQuantity(ctx: Context, lang: Lang, type: MoveType) {
  const s = S[lang];
  return ctx.reply(type === "IN" ? s.qtyIn : s.qtyOut, {
    reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel"),
  });
}

bot.command("start", async (ctx) => {
  if (!ctx.from) return;
  await clearState(String(ctx.from.id));
  const known = await userOf(ctx.from.id);
  const code = String(ctx.match ?? "").trim().toLowerCase();

  if (known) {
    const lang = langOf(known);
    return mainMenu(ctx, S[lang].hello(known.name), lang);
  }

  if (!code) return ctx.reply(S.ru.startHelp);

  // 1) Код привязки Telegram к уже существующему аккаунту.
  const link = await prisma.telegramLink.findUnique({
    where: { code },
    include: { user: { include: { company: true } } },
  });
  if (link) {
    if (link.expiresAt < new Date()) {
      await prisma.telegramLink.delete({ where: { id: link.id } }).catch(() => undefined);
      return ctx.reply(S.ru.linkExpired);
    }
    const lang: Lang = link.user.company.language === "uz" ? "uz" : "ru";
    try {
      await prisma.$transaction([
        prisma.user.update({ where: { id: link.userId }, data: { telegramId: String(ctx.from.id) } }),
        prisma.telegramLink.delete({ where: { id: link.id } }),
      ]);
    } catch {
      return ctx.reply(S[lang].tgBusy);
    }
    const linked = await prisma.user.findUnique({ where: { id: link.userId }, include: { company: true } });
    return mainMenu(ctx, S[lang].linked(linked?.name ?? "", linked?.company.name ?? ""), lang);
  }

  // 2) Обычное приглашение сотрудника.
  const invitation = await prisma.invitation.findUnique({ where: { code } });
  if (!invitation || invitation.usedAt || invitation.expiresAt < new Date()) {
    return ctx.reply(S.ru.codeBad);
  }
  const company = await prisma.company.findUnique({
    where: { id: invitation.companyId },
    select: { language: true, name: true },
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
        telegramId: String(ctx.from!.id),
      },
      include: { company: true },
    });
  });
  if (!created) return ctx.reply(S[lang].codeUsed);
  return mainMenu(ctx, S[lang].connected(created.name, company?.name ?? ""), lang);
});

bot.command(["menu", "help"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  return mainMenu(ctx, S[lang].choose, lang);
});

bot.command(["stock", "ostatki", "qoldiq"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  return sendStock(ctx, user);
});

bot.command(["in", "prihod", "qabul"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  if (!canReceive(user.role)) return ctx.reply(S[langOf(user)].noAccess);
  return sendProducts(ctx, user, "IN");
});

bot.command(["out", "rashod", "chiqim"], async (ctx) => {
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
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
  });
  return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
});

bot.command(["cancel", "otmena", "bekor"], async (ctx) => {
  if (ctx.from) await clearState(String(ctx.from.id));
  const user = ctx.from ? await userOf(ctx.from.id) : null;
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  return mainMenu(ctx, S[lang].choose, lang);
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
  return mainMenu(ctx, S[lang].choose, lang);
});

bot.callbackQuery("m:stock", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  return sendStock(ctx, user, true);
});

bot.callbackQuery("m:in", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  if (!canReceive(user.role)) return ctx.reply(S[langOf(user)].noAccess);
  return sendProducts(ctx, user, "IN");
});

bot.callbackQuery("m:out", async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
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
  });
  return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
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
  const kb = new InlineKeyboard();
  if (canReceive(user.role)) kb.text(`📥 ${s.in}`, `p:in:${product.id}`);
  if (canIssue(user.role)) kb.text(`📤 ${s.out}`, `p:out:${product.id}`);
  kb.row().text(s.cancel, "m:cancel");
  return ctx.reply(lines.join("\n"), { reply_markup: kb });
});

bot.callbackQuery(/^s:(in|out)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const lang = langOf(user);
  const s = S[lang];
  const type: MoveType = ctx.match[1] === "in" ? "IN" : "OUT";
  if ((type === "IN" && !canReceive(user.role)) || (type === "OUT" && !canIssue(user.role))) {
    return ctx.reply(s.noAccess);
  }
  await setState(String(ctx.from.id), { productId: "", orderId: null, step: "search", type });
  return ctx.reply(s.searchPrompt, { reply_markup: new InlineKeyboard().text(s.cancel, "m:cancel") });
});

bot.callbackQuery(/^pg:(in|out):(\d+)$/, async (ctx) => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const user = await userOf(ctx.from.id);
  if (!user) return ctx.reply(S.ru.startHelp);
  const type: MoveType = ctx.match[1] === "in" ? "IN" : "OUT";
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
  if ((type === "IN" && !canReceive(user.role)) || (type === "OUT" && !canIssue(user.role))) {
    return ctx.reply(s.noAccess);
  }

  const product = await prisma.product.findFirst({
    where: { id: ctx.match[2], companyId: user.companyId, isArchived: false },
    select: { id: true },
  });
  if (!product) return ctx.reply(s.productGone);

  if (type === "IN") {
    await setState(String(ctx.from.id), { productId: product.id, orderId: null, step: "qty", type });
    return askQuantity(ctx, lang, type);
  }

  const orders = await prisma.order.findMany({
    where: { companyId: user.companyId, status: { in: ["in_work", "ready"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  await setState(String(ctx.from.id), { productId: product.id, orderId: null, step: "order", type });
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
    return mainMenu(ctx, s.choose, lang);
  }

  if (st.step === "find") {
    return showFindResults(ctx, user, text);
  }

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
    });
  } catch (error) {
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
        where: { role: "owner", telegramId: { not: null } },
        select: { telegramId: true },
      },
    },
  });

  for (const company of companies) {
    if (company.users.length === 0) continue;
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
        select: { type: true },
      }),
    ]);

    const low = products.filter((p) => p.minStock > 0 && (p.stock?.quantity ?? 0) <= p.minStock);
    const incoming = todayMoves.filter((m) => m.type === "IN").length;
    const outgoing = todayMoves.filter((m) => m.type === "OUT").length;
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
    const sent = await Promise.all(
      company.users.map((owner) => sendTelegram(owner.telegramId, text)),
    );
    if (sent.some(Boolean)) {
      await prisma.company.update({ where: { id: company.id }, data: { lastReportAt: now } });
    }
  }
}

bot.catch((error) => console.error("Ошибка бота:", error.error));
