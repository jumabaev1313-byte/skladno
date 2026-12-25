import { MONTHS_UZ, WEEKDAYS_UZ, type Locale } from "./i18n";

export const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

export const WEEKDAYS = [
  "Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота",
];

export function fmtDate(d: Date | string | null | undefined, locale: Locale = "ru") {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  const months = locale === "uz" ? MONTHS_UZ : MONTHS;
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

export function fmtDateShort(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
}

export function fmtTime(d: Date | string, locale: Locale = "ru") {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleTimeString(locale === "uz" ? "uz-UZ" : "ru-RU", { hour: "2-digit", minute: "2-digit" });
}

export function toDateInput(d: Date | string | null | undefined) {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function fmtDateTime(d: Date | string | null | undefined, locale: Locale = "ru") {
  if (!d) return "—";
  return `${fmtDate(d, locale)}, ${fmtTime(d, locale)}`;
}

export function todayTitle(d = new Date(), locale: Locale = "ru") {
  const weekdays = locale === "uz" ? WEEKDAYS_UZ : WEEKDAYS;
  const months = locale === "uz" ? MONTHS_UZ : MONTHS;
  return `${weekdays[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function plural(n: number, forms: readonly [string, string, string]) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

export function pluralWord(n: number, forms: readonly [string, string, string], locale: Locale = "ru") {
  return `${n} ${locale === "uz" ? forms[0] : plural(n, forms)}`;
}

export const pos = (n: number) => `${n} ${plural(n, ["позиция", "позиции", "позиций"])}`;
export const ordersWord = (n: number) => `${n} ${plural(n, ["заказ", "заказа", "заказов"])}`;
export const movesWord = (n: number) => `${n} ${plural(n, ["движение", "движения", "движений"])}`;
export const workersWord = (n: number) => `${n} ${plural(n, ["сотрудник", "сотрудника", "сотрудников"])}`;
export const productsWord = (n: number) => `${n} ${plural(n, ["товар", "товара", "товаров"])}`;
export const picksWord = (n: number) => `${n} ${plural(n, ["позиция", "позиции", "позиций"])}`;

const nf = new Intl.NumberFormat("ru-RU");
const nfUz = new Intl.NumberFormat("uz-UZ");

// Деньги храним в сумах целыми числами. Так проще считать и не терять копейки.
export function fmtMoney(n: number | null | undefined, locale: Locale = "ru") {
  return `${(locale === "uz" ? nfUz : nf).format(Math.round(n || 0))} ${locale === "uz" ? "so‘m" : "сум"}`;
}

export function fmtMoneyShort(n: number | null | undefined, locale: Locale = "ru") {
  const v = Math.round(n || 0);
  const nfLocale = locale === "uz" ? nfUz : nf;
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1).replace(/\.0$/, "")} ${locale === "uz" ? "mlrd" : "млрд"}`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")} ${locale === "uz" ? "mln" : "млн"}`;
  if (v >= 10_000) return `${Math.round(v / 1_000)} ${locale === "uz" ? "ming" : "тыс"}`;
  return nfLocale.format(v);
}

export function monthStart(d = new Date()) {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  date.setDate(1);
  return date;
}

// Сколько докупить, чтобы поднять остаток до целевого запаса.
export function purchaseTarget(p: { minStock: number; targetStock?: number | null }) {
  const target = p.targetStock && p.targetStock > p.minStock ? p.targetStock : p.minStock * 2;
  return Math.max(target, p.minStock, 1);
}

export const ROLE_LABEL: Record<string, string> = {
  owner: "Владелец",
  warehouse: "Кладовщик",
  manager: "Менеджер",
  production: "Производство",
};

export const STATUS_LABEL: Record<string, string> = {
  in_work: "В работе",
  ready: "Готов",
  shipped: "Отгружен",
  cancelled: "Отменён",
};

export const STATUS_TONE: Record<string, "success" | "warn" | "info" | "danger" | "neutral"> = {
  in_work: "info",
  ready: "success",
  shipped: "neutral",
  cancelled: "danger",
};

export const REASONS = ["Общие нужды", "Ремонт", "Брак", "Другое"];

export type Period = "today" | "week" | "month" | "all";

export function periodStart(period: Period): Date | null {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (period === "today") return d;
  if (period === "week") {
    const day = (d.getDay() + 6) % 7; // Monday = 0
    d.setDate(d.getDate() - day);
    return d;
  }
  if (period === "month") {
    d.setDate(1);
    return d;
  }
  return null;
}

export const PERIOD_LABEL: Record<Period, string> = {
  today: "Сегодня",
  week: "Неделя",
  month: "Месяц",
  all: "Всё время",
};

export function asPeriod(v: string | string[] | undefined): Period {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "today" || s === "week" || s === "month" || s === "all" ? s : "month";
}

export function str(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

export function csvCell(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]) {
  return rows.map((r) => r.map(csvCell).join(";")).join("\r\n");
}

export function isLow(stock: number, min: number) {
  return min > 0 && stock <= min;
}
