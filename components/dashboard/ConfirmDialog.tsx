"use client";

import { useDialog } from "./useDialog";

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useDialog(onClose);
  return (
    <dialog
      {...dialogProps}
      className="modal-dialog is-alert"
      aria-describedby={`${titleId}-desc`}
    >
      <div className="alert-sheet">
        <h3 id={titleId}>{title}</h3>
        <p id={`${titleId}-desc`}>{message}</p>
        <div className="alert-actions">
          <button type="button" className={`btn ${danger ? "danger" : "primary"}`} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
          <button type="button" className="btn" onClick={onClose} data-modal-initial-focus>Batal</button>
        </div>
      </div>
    </dialog>
  );
}
