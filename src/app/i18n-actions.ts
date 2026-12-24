"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { LOCALE_COOKIE, normalizeLocale } from "@/lib/i18n";

/** Сохраняет выбранный язык интерфейса в cookie и обновляет текущую страницу. */
export async function setLocaleAction(formData: FormData) {
  const locale = normalizeLocale(formData.get("locale"));
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE !== "false"
    : process.env.NODE_ENV === "production";
  (await cookies()).set(LOCALE_COOKIE, locale, {
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
}
