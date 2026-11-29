import { useRef, type ReactNode } from "react";

import { useT } from "../lib/i18n";
import { Dialog, type DialogHandle } from "./Dialog";

/** A modal question. Focus lands on the safe answer; Escape and the backdrop dismiss. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const dialog = useRef<DialogHandle>(null);
  return (
    <Dialog
      ref={dialog}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={() => dialog.current?.dismiss()}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--danger"
            onClick={() => dialog.current?.dismiss(onConfirm)}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
