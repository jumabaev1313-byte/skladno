"use client";

import { useState } from "react";
import { dict, type Locale } from "@/lib/i18n";
import { Icon } from "./icon";

export function PurchaseActions({ text, locale = "ru" }: { text: string; locale?: Locale }) {
  const [copied, setCopied] = useState(false);
  const d = dict[locale].purchases.actions;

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
        {copied ? d.copied : d.copy}
      </button>
      <a className="btn" href={telegram} target="_blank" rel="noreferrer">
        <Icon name="send" size={16} /> {d.telegram}
      </a>
      <a className="btn" href="/api/export/purchases">
        <Icon name="download" size={16} /> {d.csv}
      </a>
    </div>
  );
}
