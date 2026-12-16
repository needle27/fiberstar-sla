"use client";

import type { ThemeMode } from "../types";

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
        <h3>Keluar dari akun?</h3>
        <p>
          Password diperlukan untuk masuk kembali. Perubahan offline di perangkat ini tetap berada
          dalam antrean dan akan disinkronkan setelah tersambung.
        </p>
        <div className="alert-actions">
          <button type="button" className="btn danger" onClick={onConfirm}>Keluar</button>
          <button type="button" className="btn primary" onClick={onClose}>Batal</button>
        </div>
      </div>
    </div>
  );
}


export function MoreModal({
  alertsOn,
  theme,
  canInstall,
  canManageTeams,
  canManageUsers,
  onInstall,
  onManageTeams,
  onManageUsers,
  onChangePassword,
  onToggleAlerts,
  onTheme,
  onSignOut,
  onClose,
}: {
  alertsOn: boolean;
  theme: ThemeMode;
  canInstall: boolean;
  canManageTeams: boolean;
  canManageUsers: boolean;
  onInstall: () => void;
  onManageTeams: () => void;
  onManageUsers: () => void;
  onChangePassword: () => void;
  onToggleAlerts: () => void;
  onTheme: (mode: ThemeMode) => void;
  onSignOut: () => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Pengaturan</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <div className="team-list">
          {canManageTeams && (
            <div className="team-row">
              <div className="team-row-main"><b>Kelola tim</b><small>Tim lapangan sesuai area yang diizinkan</small></div>
              <button type="button" className="btn sm" onClick={onManageTeams}>Buka</button>
            </div>
          )}
          {canManageUsers && (
            <div className="team-row">
              <div className="team-row-main"><b>Kelola akun</b><small>Tambah atau atur akun pengguna</small></div>
              <button type="button" className="btn sm" onClick={onManageUsers}>Buka</button>
            </div>
          )}
          <div className="team-row">
            <div className="team-row-main">
              <b>Tema</b>
              <small>Ikuti tema perangkat atau pilih terang/gelap</small>
            </div>
            <div className="seg">
              {(["system", "light", "dark"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn ${theme === m ? "on" : ""}`}
                  onClick={() => onTheme(m)}
                >
                  {m === "system" ? "Otomatis" : m === "light" ? "Terang" : "Gelap"}
                </button>
              ))}
            </div>
          </div>
          <div className="team-row">
            <div className="team-row-main">
              <b>Pengingat SLA</b>
              <small>Bunyi dan notifikasi saat tersisa ≤1 jam, ≤30 menit, atau SLA terlewat</small>
            </div>
            <button type="button" className={`btn sm ${alertsOn ? "wa" : ""}`} onClick={onToggleAlerts}>
              {alertsOn ? "Aktif" : "Nonaktif"}
            </button>
          </div>
          {canInstall && (
            <div className="team-row">
              <div className="team-row-main">
                <b>Pasang aplikasi</b>
                <small>Tambahkan ke layar utama untuk akses cepat</small>
              </div>
              <button type="button" className="btn sm" onClick={onInstall}>Pasang</button>
            </div>
          )}
          <div className="team-row">
            <div className="team-row-main">
              <b>Ganti password saya</b>
              <small>Ubah password akun ini dengan verifikasi password lama</small>
            </div>
            <button type="button" className="btn sm" onClick={onChangePassword}>Buka</button>
          </div>
          <div className="team-row">
            <div className="team-row-main">
              <b>Keluar</b>
              <small>Password diperlukan untuk masuk kembali</small>
            </div>
            <button type="button" className="btn sm danger" onClick={onSignOut}>Keluar</button>
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn primary" onClick={onClose}>Selesai</button>
        </div>
      </div>
    </div>
  );
}
