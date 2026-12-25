"use client";

import { useEffect, useState } from "react";

const COPY = {
  ru: {
    title: "Что-то пошло не так",
    text: "Попробуйте ещё раз. Если ошибка повторяется — обновите страницу и войдите снова.",
    retry: "Попробовать снова",
    back: "В рабочую панель",
  },
  uz: {
    title: "Nimadir xato ketdi",
    text: "Yana urinib ko'ring. Agar xatolik takrorlansa, sahifani yangilang va qayta kiring.",
    retry: "Qayta urinish",
    back: "Ish paneliga",
  },
} as const;

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [locale, setLocale] = useState<"ru" | "uz">("ru");
  useEffect(() => {
    console.error(error);
    const m = document.cookie.match(/(?:^|; )ui_lang=(ru|uz)(?:;|$)/);
    if (m?.[1] === "uz") setLocale("uz");
  }, [error]);
  const d = COPY[locale];

  return (
    <div className="empty" style={{ maxWidth: 560, margin: "48px auto" }}>
      <b>{d.title}</b>
      <span>{d.text}</span>
      <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={reset}>{d.retry}</button>
        <a className="btn" href="/dashboard">{d.back}</a>
      </div>
    </div>
  );
}
