"use client";

export function ConfirmSignOutModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="alert-sheet" onClick={(e) => e.stopPropagation()}>
        <h3>Sign out?</h3>
        <p>
          Your password is required to sign in again. Offline changes on this device remain
          in the queue and will sync once connected.
        </p>
        <div className="alert-actions">
          <button type="button" className="btn danger" onClick={onConfirm}>Sign out</button>
          <button type="button" className="btn primary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
