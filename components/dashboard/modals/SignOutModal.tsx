"use client";

import { ConfirmDialog } from "../ConfirmDialog";

export function ConfirmSignOutModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <ConfirmDialog
      title="Keluar dari aplikasi?"
      message="Anda perlu memasukkan password lagi untuk masuk kembali. Perubahan offline di perangkat ini tetap berada di antrean dan akan disinkronkan saat terhubung."
      confirmLabel="Keluar"
      danger
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
