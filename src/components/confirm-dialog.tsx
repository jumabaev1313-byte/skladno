"use client";

import { useId, useRef } from "react";
import { dict, type Locale } from "@/lib/i18n";

type Props = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  locale?: Locale;
  tone?: "danger" | "primary";
  children: React.ReactNode; // trigger
  onConfirm: () => void | Promise<void>;
};

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  locale = "ru",
  tone = "danger",
  children,
  onConfirm,
}: Props) {
  const dismissLabel = cancelLabel ?? dict[locale].common.cancel;
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <span
        onClick={() => ref.current?.showModal()}
        style={{ display: "inline-flex" }}
        role="presentation"
      >
        {children}
      </span>
      <dialog ref={ref} className="confirm-dialog" aria-labelledby={id + "-t"} aria-describedby={id + "-d"}>
        <form method="dialog">
          <h3 id={id + "-t"}>{title}</h3>
          <p id={id + "-d"}>{description}</p>
          <div className="dialog-actions">
            <button value="cancel" className="btn">{dismissLabel}</button>
            <button
              value="confirm"
              className={tone === "danger" ? "btn btn-danger" : "btn btn-primary"}
              onClick={async (e) => {
                e.preventDefault();
                await onConfirm();
                ref.current?.close();
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
