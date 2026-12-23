"use client";

import { useRouter } from "next/navigation";
import { Icon } from "./icon";
import { ConfirmDialog } from "./confirm-dialog";

export function ReturnMovementButton({ href }: { href: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      title="Оформить возврат?"
      description="Откроется форма возврата для выбранного расхода. Остаток изменится только после подтверждения возврата. / Qaytarish formasi ochiladi."
      confirmLabel="Перейти к возврату"
      cancelLabel="Отмена"
      tone="primary"
      onConfirm={() => router.push(href)}
    >
      <button className="btn btn-sm" type="button">
        <Icon name="arrowDown" size={16} /> Вернуть
      </button>
    </ConfirmDialog>
  );
}
