"use client";

import { useState } from "react";
import { revokePlanLinkAction } from "@/app/actions";
import { ConfirmDialog } from "./confirm-dialog";

export function RevokeLinkButton({
  linkId,
  title,
  description,
  confirmLabel,
  cancelLabel,
}: {
  linkId: string;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
}) {
  const [pending, setPending] = useState(false);
  return (
    <ConfirmDialog
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      onConfirm={async () => {
        if (pending) return;
        setPending(true);
        const fd = new FormData();
        fd.set("linkId", linkId);
        fd.set("back", "/admin/links");
        try {
          await revokePlanLinkAction(fd);
        } finally {
          setPending(false);
        }
      }}
    >
      <button className="btn btn-sm" type="button" disabled={pending}>
        {confirmLabel}
      </button>
    </ConfirmDialog>
  );
}
