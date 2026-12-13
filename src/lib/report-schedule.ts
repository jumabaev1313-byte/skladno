import { appTimezone, localParts } from "./time";

const MONTHS_NOM = [
  "январь", "февраль", "март", "апрель", "май", "июнь",
  "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь",
];

export function lastDayOfMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

// Сдвиг часового пояса в минутах для конкретного момента.
function timezoneOffsetMinutes(date: Date, timeZone: string) {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

// Локальное «настенное» время (Ташкент) → UTC.
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  timeZone = appTimezone(),
) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  let offset = timezoneOffsetMinutes(new Date(guess), timeZone);
  let result = new Date(guess - offset * 60000);
  const next = timezoneOffsetMinutes(result, timeZone);
  if (next !== offset) result = new Date(guess - next * 60000);
  return result;
}

export function periodOf(date: Date, timeZone = appTimezone()) {
  const p = localParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

export function previousPeriod(period: string) {
  const [year, month] = period.split("-").map(Number);
  const d = new Date(Date.UTC(year, month - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthRange(period: string, timeZone = appTimezone()) {
  const [year, month] = period.split("-").map(Number);
  const start = zonedTimeToUtc(year, month, 1, 0, 0, timeZone);
  const next = new Date(Date.UTC(year, month, 1));
  const end = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, 1, 0, 0, timeZone);
  return { start, end };
}

export function periodTitle(period: string) {
  const [year, month] = period.split("-").map(Number);
  const name = MONTHS_NOM[month - 1] ?? period;
  return `${name} ${year}`;
}

export function periodLabel(period: string) {
  const [year, month] = period.split("-").map(Number);
  return `${String(month).padStart(2, "0")}.${year}`;
}

export function localDateLabel(date: Date, timeZone = appTimezone()) {
  const p = localParts(date, timeZone);
  return `${String(p.day).padStart(2, "0")}.${String(p.month).padStart(2, "0")}.${p.year}`;
}

export type ReportSchedule = {
  reportEnabled: boolean;
  reportDay: number;
  reportHour: number;
};

function occurrenceFor(
  year: number,
  month: number,
  reportDay: number,
  reportHour: number,
  timeZone: string,
) {
  const day = reportDay === 0 ? lastDayOfMonth(year, month) : Math.min(Math.max(reportDay, 1), 28);
  return zonedTimeToUtc(year, month, day, reportHour, 0, timeZone);
}

// Ближайшее прошедшее срабатывание расписания. Отчёт всегда за предыдущий
// полный месяц относительно даты срабатывания.
export function dueReport(
  company: ReportSchedule,
  now = new Date(),
  timeZone = appTimezone(),
): { period: string; occurrence: Date } | null {
  if (!company.reportEnabled) return null;
  const local = localParts(now, timeZone);
  const reportHour = Number.isInteger(company.reportHour)
    ? Math.min(Math.max(company.reportHour, 0), 23)
    : 9;

  let best: { period: string; occurrence: Date } | null = null;
  // Смотрим текущий и два предыдущих месяца: так отчёт не теряется, если
  // ежедневный cron пропустил день или сработал позже выбранного часа.
  for (const back of [0, 1, 2]) {
    const monthRef = new Date(Date.UTC(local.year, local.month - 1 - back, 1));
    const year = monthRef.getUTCFullYear();
    const month = monthRef.getUTCMonth() + 1;
    const occurrence = occurrenceFor(year, month, company.reportDay, reportHour, timeZone);
    if (occurrence <= now && (!best || occurrence > best.occurrence)) {
      best = {
        occurrence,
        period: previousPeriod(`${year}-${String(month).padStart(2, "0")}`),
      };
    }
  }
  return best;
}

// Для ручной команды /report: прошлый полный месяц относительно сегодняшней даты.
export function manualReportPeriod(now = new Date(), timeZone = appTimezone()) {
  return previousPeriod(periodOf(now, timeZone));
}
