import Link from "next/link";
import { Icon } from "@/components/icon";
import { getLocale } from "@/lib/locale";
import { dict } from "@/lib/i18n";

export default async function NotFound() {
  const locale = await getLocale();
  const d = dict[locale].notFound;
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
