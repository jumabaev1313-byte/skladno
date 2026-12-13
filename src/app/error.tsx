"use client";

import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="empty" style={{ maxWidth: 560, margin: "48px auto" }}>
      <b>Что-то пошло не так</b>
      <span>Попробуйте ещё раз. Если ошибка повторяется — обновите страницу и войдите снова.</span>
      <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
        <button className="btn btn-primary" onClick={reset}>Попробовать снова</button>
        <a className="btn" href="/dashboard">В рабочую панель</a>
      </div>
    </div>
  );
}
