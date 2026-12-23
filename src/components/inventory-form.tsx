"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { applyInventoryAction } from "@/app/actions";
import { Icon } from "./icon";
import { Notice } from "./ui";
import { ConfirmDialog } from "./confirm-dialog";

function SubmitButton({ onConfirm }: { onConfirm: () => void }) {
  const { pending } = useFormStatus();
  return (
    <ConfirmDialog
      title="Подтвердить инвентаризацию?"
      description="Сервер пересчитает остатки по фактическим значениям и создаст корректирующие движения только там, где есть расхождение. / Faqat farq bo'lgan joylarda tuzatish yaratiladi."
      confirmLabel="Подтвердить"
      cancelLabel="Отмена"
      tone="primary"
      onConfirm={onConfirm}
    >
      <button className="btn btn-primary" type="button" disabled={pending}>
        <Icon name="check" size={18} /> {pending ? "Проводим... / Saqlanmoqda..." : "Подтвердить инвентаризацию / Tasdiqlash"}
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

export function InventoryForm({ rows, operationId, startedAt }: { rows: InventoryRow[]; operationId: string; startedAt: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [actual, setActual] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.productId, String(r.systemQty)])),
  );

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
              <th>Товар / Tovar</th>
              <th>Код / Kod</th>
              <th className="right">На складе / Omborda</th>
              <th className="right">Фактически / Amalda</th>
              <th className="right">Разница / Farq</th>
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
        <label>Примечание к инвентаризации / Inventarizatsiya izohi</label>
        <input className="input" name="note" placeholder="Например, пересчёт после приёмки / Masalan, qabuldan keyin sanash" />
      </div>
      <Notice icon="alert">
        Разница показана для проверки. При проведении сервер сам перечитает остатки и создаст корректирующие
        движения только по товарам с расхождением. / Farq tekshirish uchun ko'rsatiladi. Tasdiqlanganda server qoldiqlarni
        qayta o'qiydi va faqat farq bo'lgan tovarlar bo'yicha tuzatishlar yaratadi.
      </Notice>
      <div>
        <SubmitButton onConfirm={() => formRef.current?.requestSubmit()} />
      </div>
    </form>
  );
}
