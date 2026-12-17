"use client";

import type { ThemeMode } from "../types";
import { roleLabel } from "@/lib/permissions";
import { areaLabel } from "@/lib/areas";
import { useDashboard } from "../DashboardContext";
import { Icon } from "../ui";

const THEMES: { key: ThemeMode; label: string; icon: "sun" | "moon" | "settings" }[] = [
  { key: "system", label: "Otomatis", icon: "settings" },
  { key: "light", label: "Terang", icon: "sun" },
  { key: "dark", label: "Gelap", icon: "moon" },
];

export function SettingsPage() {
  const d = useDashboard();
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
            <b>Pengingat SLA</b>
            <small>Bunyi dan notifikasi saat tersisa ≤1 jam, ≤30 menit, atau SLA terlewat.</small>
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
                ? `${d.pendingCount} perubahan masih dalam antrean offline.`
                : d.online ? "Semua perubahan tersinkron." : "Perangkat offline — perubahan akan antre otomatis."}
            </small>
          </div>
          <div className="setting-actions">
            <button className="btn sm" onClick={() => void d.flushQueue()} disabled={d.syncing}>
              <Icon name="refresh" size={14} /> Sinkronkan
            </button>
            {d.pendingCount > 0 && (
              <button className="btn sm danger" onClick={d.discardQueue}>Batalkan antrean</button>
            )}
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Ekspor data</b>
            <small>Unduh rekap tiket periode berjalan dalam format CSV.</small>
          </div>
          <button className="btn sm" onClick={d.exportCsv}><Icon name="download" size={14} /> Unduh CSV</button>
        </div>
      </section>

      <section className="panel settings-group">
        <h3>Akses & akun</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>Ganti password saya</b>
            <small>Verifikasi password lama, lalu masukkan password baru minimal 8 karakter. Anda akan diminta masuk lagi.</small>
          </div>
          <button className="btn sm" onClick={() => d.setPasswordOpen(true)}><Icon name="settings" size={14} /> Ubah</button>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Keluar</b>
            <small>Akhiri sesi di perangkat ini.</small>
          </div>
          <button className="btn sm danger" onClick={() => d.setSignOutOpen(true)}><Icon name="logout" size={14} /> Keluar</button>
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
      </section>

      <p className="version-note">TRIDENT JKT · Panel operasional SLA</p>
    </div>
  );
}
