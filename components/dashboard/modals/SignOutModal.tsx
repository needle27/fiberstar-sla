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
        <h3>Keluar dari aplikasi?</h3>
        <p>
          Anda perlu memasukkan password lagi untuk masuk kembali. Perubahan offline di perangkat ini
          tetap berada di antrean dan akan disinkronkan saat terhubung.
        </p>
        <div className="alert-actions">
          <button type="button" className="btn danger" onClick={onConfirm}>Keluar</button>
          <button type="button" className="btn primary" onClick={onClose}>Batal</button>
        </div>
      </div>
    </div>
  );
}
