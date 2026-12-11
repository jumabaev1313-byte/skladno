import Link from "next/link";
import { Icon } from "@/components/icon";

export default function NotFound() {
  return (
    <div className="empty" style={{ maxWidth: 520, margin: "48px auto" }}>
      <Icon name="search" size={30} className="ico" />
      <b>Страница не найдена</b>
      <span>Возможно, ссылка устарела или запись была удалена.</span>
      <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <Link href="/" className="btn btn-primary">На главную</Link>
        <Link href="/products" className="btn">К товарам</Link>
      </div>
    </div>
  );
}
