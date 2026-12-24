import { cookies } from "next/headers";
import { LOCALE_COOKIE, normalizeLocale, type Locale } from "./i18n";

/** Язык интерфейса: переключатель пользователя (cookie), иначе язык компании. */
export async function getLocale(fallback: unknown = "ru"): Promise<Locale> {
  try {
    const value = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (value === "ru" || value === "uz") return value;
  } catch {
    // Вне запроса (например, при сборке) cookie недоступны.
  }
  return normalizeLocale(fallback);
}
