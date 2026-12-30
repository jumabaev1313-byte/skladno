"use client";

import { useState } from "react";

/** Копирование одноразовой ссылки активации в буфер обмена (без логирования кода). */
export function CopyLinkButton({
  path,
  label,
  copiedLabel,
}: {
  path: string;
  label: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-primary"
      type="button"
      onClick={async () => {
        const url = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          // Буфер недоступен (например, http без HTTPS) — текст ссылки виден рядом для ручного копирования.
        }
        setCopied(true);
      }}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}
