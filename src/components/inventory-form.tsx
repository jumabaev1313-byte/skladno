"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { applyInventoryAction } from "@/app/actions";
import { dict, type Locale } from "@/lib/i18n";
import { Icon } from "./icon";
import { Notice } from "./ui";
import { ConfirmDialog } from "./confirm-dialog";

function SubmitButton({ onConfirm, locale }: { onConfirm: () => void; locale: Locale }) {
  const { pending } = useFormStatus();
  const d = dict[locale].dialog;
  return (
    <ConfirmDialog
      title={d.inventoryTitle}
      description={d.inventoryText}
      confirmLabel={d.inventoryConfirm}
      cancelLabel={d.inventoryDismiss}
      locale={locale}
      tone="primary"
      onConfirm={onConfirm}
    >
      <button className="btn btn-primary" type="button" disabled={pending}>
        <Icon name="check" size={18} /> {pending ? d.processing : d.inventorySubmit}
      </button>
    </ConfirmDialog>
  );
}

export type InventoryRow = {
  productId: string;
  name: string;
  code: string | null;
  unit: string;
  systemQty: number;
};

export function InventoryForm({
  rows,
  operationId,
  startedAt,
  locale = "ru",
}: {
  rows: InventoryRow[];
  operationId: string;
  startedAt: string;
  locale?: Locale;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [actual, setActual] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.productId, String(r.systemQty)])),
  );
  const d = dict[locale].inventory.form;

  // Разница на экране — только подсказка. Сервер пересчитывает остатки и
  // расхождение заново; клиентские systemQty/difference в items не принимаются.
  const items = rows.map((r) => ({
    productId: r.productId,
    actualQty: Number(actual[r.productId]),
  }));

  return (
    <form ref={formRef} action={applyInventoryAction} className="form">
      <input type="hidden" name="back" value="/inventory" />
      <input type="hidden" name="operationId" value={operationId} />
      <input type="hidden" name="startedAt" value={startedAt} />
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <div className="table-wrap cards-mobile">
        <table className="table-cards">
          <thead>
            <tr>
              <th>{d.thProduct}</th>
              <th>{d.thCode}</th>
              <th className="right">{d.thStock}</th>
              <th className="right">{d.thActual}</th>
              <th className="right">{d.thDiff}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const value = actual[r.productId] ?? String(r.systemQty);
              const n = Number(value);
              const valid = Number.isSafeInteger(n) && n >= 0;
              const diff = valid ? n - r.systemQty : 0;
              return (
                <tr key={r.productId}>
                  <td className="strong">{r.name}</td>
                  <td className="muted num">{r.code || "—"}</td>
                  <td className="right num">{r.systemQty} {r.unit}</td>
                  <td className="right">
                    <input
                      className="input"
                      name={`actual-${r.productId}`}
                      type="number"
                      min={0}
                      step={1}
                      value={value}
                      onChange={(e) => setActual((s) => ({ ...s, [r.productId]: e.target.value }))}
                      style={{ width: 110, textAlign: "right" }}
                    />
                  </td>
                  <td className={`right num strong ${diff > 0 ? "qty-in" : diff < 0 ? "qty-out" : "muted"}`}>
                    {valid ? (diff > 0 ? `+${diff}` : diff === 0 ? "0" : String(diff)) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="field" style={{ maxWidth: 480 }}>
        <label>{d.noteLabel}</label>
        <input className="input" name="note" placeholder={d.notePlaceholder} />
      </div>
      <Notice icon="alert">{d.notice}</Notice>
      <div>
        <SubmitButton onConfirm={() => formRef.current?.requestSubmit()} locale={locale} />
      </div>
    </form>
  );
}
