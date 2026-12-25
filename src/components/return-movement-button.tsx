"use client";

import { useRouter } from "next/navigation";
import { dict, type Locale } from "@/lib/i18n";
import { Icon } from "./icon";
import { ConfirmDialog } from "./confirm-dialog";

export function ReturnMovementButton({ href, locale = "ru" }: { href: string; locale?: Locale }) {
  const router = useRouter();
  const d = dict[locale].dialog;
  return (
    <ConfirmDialog
      title={d.returnTitle}
      description={d.returnText}
      confirmLabel={d.returnConfirm}
      cancelLabel={d.returnDismiss}
      locale={locale}
      tone="primary"
      onConfirm={() => router.push(href)}
    >
      <button className="btn btn-sm" type="button">
        <Icon name="arrowDown" size={16} /> {d.returnTrigger}
      </button>
    </ConfirmDialog>
  );
}
