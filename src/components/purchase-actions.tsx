"use client";

import { useState } from "react";
import { Icon } from "./icon";

export function PurchaseActions({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const telegram = `https://t.me/share/url?text=${encodeURIComponent(text)}`;

  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
      <button type="button" className="btn btn-primary" onClick={copy}>
        <Icon name={copied ? "check" : "orders"} size={16} />
        {copied ? "Скопировано" : "Скопировать для поставщика"}
      </button>
      <a className="btn" href={telegram} target="_blank" rel="noreferrer">
        <Icon name="send" size={16} /> Отправить в Telegram
      </a>
      <a className="btn" href="/api/export/purchases">
        <Icon name="download" size={16} /> Скачать CSV
      </a>
    </div>
  );
}
