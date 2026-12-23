"use client";

import { useRef } from "react";
import { cancelMovementAction } from "@/app/actions";
import { Icon } from "./icon";
import { ConfirmDialog } from "./confirm-dialog";

export function CancelMovementButton({
  movementId,
  back,
}: {
  movementId: string;
  back: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <form ref={formRef} action={cancelMovementAction}>
      <input type="hidden" name="movementId" value={movementId} />
      <input type="hidden" name="back" value={back} />
      <ConfirmDialog
        title="Отменить движение?"
        description="Будет создана встречная запись, а остаток пересчитается. / Qarama-qarshi yozuv yaratiladi."
        confirmLabel="Да, отменить"
        cancelLabel="Не отменять"
        tone="danger"
        onConfirm={() => formRef.current?.requestSubmit()}
      >
        <button className="btn btn-sm" type="button" title="Отменить движение / Bekor qilish">
          <Icon name="x" size={16} /> Отменить
        </button>
      </ConfirmDialog>
    </form>
  );
}
