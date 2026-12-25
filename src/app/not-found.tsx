import Link from "next/link";
import { cookies } from "next/headers";
import { Icon } from "@/components/icon";
import { normalizeLocale } from "@/lib/i18n";
import { LOCALE_COOKIE } from "@/lib/i18n";

const COPY = {
  ru: {
    title: "Страница не найдена",
    text: "Возможно, ссылка устарела или запись была удалена.",
    home: "На главную",
    products: "К товарам",
  },
  uz: {
    title: "Sahifa topilmadi",
    text: "Ehtimol, havola eskirgan yoki yozuv o'chirilgan.",
    home: "Bosh sahifaga",
    products: "Tovarlarga",
  },
} as const;

export default async function NotFound() {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = normalizeLocale(value);
  const d = COPY[locale];
  return (
    <div className="empty" style={{ maxWidth: 520, margin: "48px auto" }}>
      <Icon name="search" size={30} className="ico" />
      <b>{d.title}</b>
      <span>{d.text}</span>
      <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <Link href="/" className="btn btn-primary">{d.home}</Link>
        <Link href="/products" className="btn">{d.products}</Link>
      </div>
    </div>
  );
}
