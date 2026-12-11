export const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

export const WEEKDAYS = [
  "Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота",
];

export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function fmtDateShort(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
}

export function fmtTime(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

export function toDateInput(d: Date | string | null | undefined) {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function fmtDateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  return `${fmtDate(d)}, ${fmtTime(d)}`;
}

export function todayTitle(d = new Date()) {
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function plural(n: number, forms: [string, string, string]) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}

export const pos = (n: number) => `${n} ${plural(n, ["позиция", "позиции", "позиций"])}`;
export const ordersWord = (n: number) => `${n} ${plural(n, ["заказ", "заказа", "заказов"])}`;
export const movesWord = (n: number) => `${n} ${plural(n, ["движение", "движения", "движений"])}`;
export const workersWord = (n: number) => `${n} ${plural(n, ["сотрудник", "сотрудника", "сотрудников"])}`;
export const productsWord = (n: number) => `${n} ${plural(n, ["товар", "товара", "товаров"])}`;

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
