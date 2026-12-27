"use client";

import Link from "next/link";
import type { ThemeMode } from "../types";
import { roleLabel } from "@/lib/permissions";
import { areaLabel } from "@/lib/areas";
import { useDashboard, useOverlayActions } from "../DashboardContext";
import { Icon } from "../ui";

const THEMES: { key: ThemeMode; label: string; icon: "sun" | "moon" | "settings" }[] = [
  { key: "system", label: "Sistem", icon: "settings" },
  { key: "light", label: "Terang", icon: "sun" },
  { key: "dark", label: "Gelap", icon: "moon" },
];

export function SettingsPage() {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const me = d.me;
  const scopeLabel = areaLabel(me?.areaIds ?? [], d.areas);

  return (
    <div className="page settings-page">
      <section className="panel profile-panel">
        <div className="profile-avatar">{(me?.name ?? "?").slice(0, 1).toUpperCase()}</div>
        <div className="profile-main">
          <h2>{me?.name ?? "—"}</h2>
          <p>@{me?.username ?? "—"} · {me ? roleLabel(me.role) : "—"} · {scopeLabel}</p>
        </div>
        <span className="pill teal">Sesi aktif</span>
      </section>

      <section className="panel settings-group">
        <h3>Tampilan</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>Tema</b>
            <small>Ikuti pengaturan perangkat atau pilih tema tetap.</small>
          </div>
          <div className="seg">
            {THEMES.map((t) => (
              <button key={t.key} className={`seg-btn${d.theme === t.key ? " on" : ""}`} onClick={() => d.setTheme(t.key)}>
                <Icon name={t.icon} size={14} /> <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel settings-group">
        <h3>Operasional</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>Alert SLA</b>
            <small>Suara dan notifikasi saat sisa ≤1 jam, sisa ≤30 menit, atau over SLA.</small>
          </div>
          <button className={`btn sm${d.alertsOn ? " primary" : ""}`} onClick={() => void d.toggleAlerts()}>
            <Icon name="bell" size={14} /> {d.alertsOn ? "Aktif" : "Nonaktif"}
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Sinkronisasi data</b>
            <small>
              {d.pendingCount > 0
                ? `${d.pendingCount} perubahan masih berada di antrean offline.`
                : d.online ? "Semua perubahan sudah tersinkron." : "Perangkat offline. Perubahan akan masuk antrean secara otomatis."}
            </small>
          </div>
          <div className="setting-actions">
            <button className="btn sm" onClick={() => void d.flushQueue()} disabled={d.syncing}>
              <Icon name="refresh" size={14} /> Sinkron
            </button>
            {d.pendingCount > 0 && (
              <button className="btn sm danger" onClick={d.discardQueue}>Hapus antrean</button>
            )}
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Ekspor data</b>
            <small>Unduh rekap tiket periode aktif dalam format CSV.</small>
          </div>
          <button className="btn sm" onClick={d.exportCsv}><Icon name="download" size={14} /> Unduh CSV</button>
        </div>
      </section>

      <section className="panel settings-group">
        <h3>Akses & akun</h3>
        {d.canUsers && (
          <div className="setting-row">
            <div className="setting-main">
              <b>Kelola pengguna</b>
              <small>Buat akun, atur role, dan atur akses area.</small>
            </div>
            <Link href="/users" className="btn sm"><Icon name="users" size={14} /> Buka Pengguna</Link>
          </div>
        )}
        <div className="setting-row">
          <div className="setting-main">
            <b>Ubah password saya</b>
            <small>Masukkan password saat ini, lalu password baru minimal 8 karakter. Anda perlu masuk kembali setelah berhasil.</small>
          </div>
          <button className="btn sm" onClick={() => overlay.setPasswordOpen(true)}><Icon name="settings" size={14} /> Ubah</button>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Keluar</b>
            <small>Akhiri sesi di perangkat ini.</small>
          </div>
          <button className="btn sm danger" onClick={() => overlay.setSignOutOpen(true)}><Icon name="logout" size={14} /> Keluar</button>
        </div>
      </section>

      <section className="panel settings-group">
        <h3>Aplikasi</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>Pasang ke layar utama</b>
            <small>
              {d.installed
                ? "Aplikasi sudah terpasang di perangkat ini."
                : "Akses lebih cepat seperti aplikasi native."}
            </small>
          </div>
          {d.installed ? (
            <span className="pill teal">Terpasang</span>
          ) : (
            <button className="btn sm" onClick={() => void d.triggerInstall()}>
              <Icon name="download" size={14} /> Pasang aplikasi
            </button>
          )}
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Versi aplikasi</b>
            <small>TRIDENT JKT</small>
          </div>
          <span className="version-badge mono">{process.env.NEXT_PUBLIC_APP_VERSION}</span>
        </div>
      </section>

      <p className="version-note">
        © Instagram{" "}
        <a href="https://www.instagram.com/needle_27/" target="_blank" rel="noopener noreferrer">
          needle_27
        </a>
      </p>
    </div>
  );
}
