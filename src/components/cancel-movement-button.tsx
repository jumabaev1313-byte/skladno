"use client";

import { cancelMovementAction } from "@/app/actions";
import { Icon } from "./icon";

export function CancelMovementButton({
  movementId,
  back,
}: {
  movementId: string;
  back: string;
}) {
  return (
    <form
      action={cancelMovementAction}
      onSubmit={(e) => {
        if (
          !window.confirm(
            "Отменить это движение? Будет создана встречная запись и пересчитан остаток. / Bu harakatni bekor qilish? Qarama-qarshi yozuv yaratilib, qoldiq qayta hisoblanadi.",
          )
        ) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="movementId" value={movementId} />
      <input type="hidden" name="back" value={back} />
      <button className="btn btn-sm" type="submit" title="Отменить движение встречной записью / Harakatni qarama-qarshi yozuv bilan bekor qilish">
        <Icon name="x" size={14} /> Отменить
      </button>
    </form>
  );
}
