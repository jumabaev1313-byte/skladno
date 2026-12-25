"use client";

import { useRef } from "react";
import { cancelMovementAction } from "@/app/actions";
import { dict, type Locale } from "@/lib/i18n";
import { Icon } from "./icon";
import { ConfirmDialog } from "./confirm-dialog";

export function CancelMovementButton({
  movementId,
  back,
  locale = "ru",
}: {
  movementId: string;
  back: string;
  locale?: Locale;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const d = dict[locale].dialog;
  return (
    <form ref={formRef} action={cancelMovementAction}>
      <input type="hidden" name="movementId" value={movementId} />
      <input type="hidden" name="back" value={back} />
      <ConfirmDialog
        title={d.cancelMovementTitle}
        description={d.cancelMovementText}
        confirmLabel={d.cancelConfirm}
        cancelLabel={d.cancelDismiss}
        locale={locale}
        tone="danger"
        onConfirm={() => formRef.current?.requestSubmit()}
      >
        <button className="btn btn-sm" type="button" title={d.cancelTriggerHint}>
          <Icon name="x" size={16} /> {d.cancelTrigger}
        </button>
      </ConfirmDialog>
    </form>
  );
}
