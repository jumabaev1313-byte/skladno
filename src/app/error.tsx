"use client";

import { useEffect, useState } from "react";
import { dict, type Locale } from "@/lib/i18n";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [locale, setLocale] = useState<Locale>(() => {
    if (typeof document === "undefined") return "ru";
    const m = document.cookie.match(/(?:^|; )ui_lang=(ru|uz)(?:;|$)/);
    return m?.[1] === "uz" ? "uz" : "ru";
  });
  useEffect(() => {
    console.error(error);
    const m = document.cookie.match(/(?:^|; )ui_lang=(ru|uz)(?:;|$)/);
    if (m?.[1] === "uz") setLocale("uz");
  }, [error]);
  const d = dict[locale].errorPage;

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
