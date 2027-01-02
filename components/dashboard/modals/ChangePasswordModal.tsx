"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/client-api";
import { DIALOG_EXIT_MS, useDialog } from "../useDialog";

export function ChangePasswordModal({
  username,
  onClose,
  onError,
}: {
  username: string;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const router = useRouter();
  const { titleId, dialogProps } = useDialog(onClose, { lightDismiss: false });
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (newPassword.length < 8) {
      setError("Password baru minimal 8 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi password baru tidak cocok.");
      return;
    }
    setBusy(true);
    try {
      const { ok, error } = await apiFetch("/api/me/password", {
        method: "POST",
        json: { currentPassword, newPassword },
      }, "Gagal mengubah password.");
      if (!ok) throw new Error(error ?? "Gagal mengubah password.");

      // The API bumps sessionVersion, so this session is already invalid. Send the
      // user to login and show a durable message there (toast would vanish on navigate).
      sessionStorage.setItem("fs_pw_changed", "1");
      onClose();
      // Tunggu animasi tutup modal selesai sebelum berpindah ke /login.
      window.setTimeout(() => {
        router.replace("/login");
        router.refresh();
      }, DIALOG_EXIT_MS);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal mengubah password.";
      setError(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog {...dialogProps} className="modal-dialog is-compact">
      <div className="modal-card">
        <div className="modal-head">
          <h3 id={titleId}>Ubah password saya</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Akun <b>@{username}</b>. Masukkan password saat ini, lalu password baru minimal 8 karakter.
          Anda perlu masuk kembali setelah berhasil.
        </p>
        <form className="modal-form" style={{ display: "grid", gap: 10 }} onSubmit={submit}>
          <label>Password saat ini
            <input className="field" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
          </label>
          <label>Password baru
            <input className="field" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required />
          </label>
          <label>Ulangi password baru
            <input className="field" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={8} required />
          </label>
          {error && <div className="err" style={{ color: "var(--crit)", fontSize: 13 }}>{error}</div>}
          <div className="modal-foot" style={{ padding: 0 }}>
            <button type="button" className="btn sm" onClick={onClose}>Batal</button>
            <button type="submit" className="btn primary sm" disabled={busy || !currentPassword || newPassword.length < 8 || newPassword !== confirmPassword}>
              {busy ? "Menyimpan…" : "Simpan password"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
