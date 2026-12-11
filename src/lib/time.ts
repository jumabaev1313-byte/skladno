// Часовой пояс приложения. На сервере задаётся через TZ/APP_TIMEZONE,
// локально по умолчанию — Ташкент, чтобы время в журнале совпадало с ожиданием.
export function appTimezone() {
  return process.env.APP_TIMEZONE || process.env.TZ || "Asia/Tashkent";
}

export function localParts(date: Date, timeZone = appTimezone()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const p: Record<string, string> = {};
  for (const part of parts) if (part.type !== "literal") p[part.type] = part.value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

export function localDay(date: Date, timeZone = appTimezone()) {
  const p = localParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function localMinutes(date: Date, timeZone = appTimezone()) {
  const p = localParts(date, timeZone);
  return p.hour * 60 + p.minute;
}

function timezoneOffsetMinutes(date: Date, timeZone: string) {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

export function startOfLocalDay(date: Date, timeZone = appTimezone()) {
  const day = localDay(date, timeZone);
  const guess = new Date(`${day}T00:00:00Z`);
  const offset = timezoneOffsetMinutes(guess, timeZone);
  return new Date(guess.getTime() - offset * 60000);
}

export function formatLocalDate(date: Date, language: string, timeZone = appTimezone()) {
  return new Intl.DateTimeFormat(language === "uz" ? "uz-UZ" : "ru-RU", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}
