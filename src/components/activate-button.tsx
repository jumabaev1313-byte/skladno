"use client";

import { useState } from "react";
import { activatePlanLinkAction } from "@/app/actions";
import { ConfirmDialog } from "./confirm-dialog";

export function ActivateButton({
  code,
  confirmTitle,
  confirmDescription,
  confirmLabel,
  pendingLabel,
  cancelLabel,
}: {
  code: string;
  confirmTitle: string;
  confirmDescription: string;
  confirmLabel: string;
  pendingLabel: string;
  cancelLabel: string;
}) {
  const [pending, setPending] = useState(false);
  return (
    <ConfirmDialog
      title={confirmTitle}
      description={confirmDescription}
      confirmLabel={pending ? pendingLabel : confirmLabel}
      cancelLabel={cancelLabel}
      tone="primary"
      onConfirm={async () => {
        if (pending) return;
        setPending(true);
        const fd = new FormData();
        fd.set("code", code);
        try {
          await activatePlanLinkAction(fd);
        } finally {
          setPending(false);
        }
      }}
    >
      <button className="btn btn-primary btn-lg" type="button" disabled={pending}>
        {pending ? pendingLabel : confirmLabel}
      </button>
    </ConfirmDialog>
  );
}
