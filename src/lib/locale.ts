import { cookies } from "next/headers";
import { LOCALE_COOKIE, normalizeLocale, type Locale } from "./i18n";
import { me } from "./session";
import { prisma } from "./db";

/**
 * Язык интерфейса: переключатель пользователя (cookie ui_lang),
 * иначе язык компании из БД, иначе переданный fallback / RU.
 */
export async function getLocale(fallback?: unknown): Promise<Locale> {
  try {
    const value = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (value === "ru" || value === "uz") return value;
  } catch {
    // Вне запроса (например, при сборке) cookie недоступны.
  }
  if (fallback === "ru" || fallback === "uz") return fallback;
  try {
    const u = await me();
    if (u) {
      const company = await prisma.company.findUnique({
        where: { id: u.companyId },
        select: { language: true },
      });
      if (company?.language === "ru" || company?.language === "uz") return company.language;
    }
  } catch {
    // Нет сессии/БД (например, при сборке или на публичной странице).
  }
  return normalizeLocale(fallback);
}
