import { setLocaleAction } from "@/app/i18n-actions";
import type { Locale } from "@/lib/i18n";

export function LanguageSwitch({ locale, className = "" }: { locale: Locale; className?: string }) {
  return (
    <form action={setLocaleAction} className={`lang-switch${className ? " " + className : ""}`} aria-label="RU / UZ">
      <button
        type="submit"
        name="locale"
        value="ru"
        className={`lang-btn${locale === "ru" ? " active" : ""}`}
        aria-pressed={locale === "ru"}
        title="Русский"
      >
        RU
      </button>
      <button
        type="submit"
        name="locale"
        value="uz"
        className={`lang-btn${locale === "uz" ? " active" : ""}`}
        aria-pressed={locale === "uz"}
        title="Oʻzbekcha"
      >
        UZ
      </button>
    </form>
  );
}
