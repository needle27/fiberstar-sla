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
  const { ref, titleId } = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div
        ref={ref}
        className="alert-sheet"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${titleId}-desc`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id={titleId}>{title}</h3>
        <p id={`${titleId}-desc`}>{message}</p>
        <div className="alert-actions">
          <button type="button" className={`btn ${danger ? "danger" : "primary"}`} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
          <button type="button" className="btn" onClick={onClose} data-modal-initial-focus>Batal</button>
        </div>
      </div>
    </div>
  );
}
