import { useRef, type ReactNode } from "react";

import { useT } from "../lib/i18n";
import { Dialog, type DialogHandle } from "./Dialog";

/** A modal question. Focus lands on the safe answer; Escape and the backdrop dismiss. The
 *  confirm button is danger-red unless `tone` says otherwise. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
  tone,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  /** "danger" (the default) fits destructive actions; "primary" fits bold but safe ones. */
  tone?: "danger" | "primary";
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
            className={`btn btn--ghost ${tone === "primary" ? "btn--primary" : "btn--danger"}`}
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
