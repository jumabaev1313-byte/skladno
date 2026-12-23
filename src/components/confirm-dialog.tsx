"use client";

import { useId, useRef } from "react";

type Props = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  children: React.ReactNode; // trigger
  onConfirm: () => void | Promise<void>;
};

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = "Отмена",
  tone = "danger",
  children,
  onConfirm,
}: Props) {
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
            <button value="cancel" className="btn">{cancelLabel}</button>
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
