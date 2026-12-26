"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ThemeMode } from "../types";
import { roleLabel } from "@/lib/permissions";
import { scopeSuffix } from "@/lib/areas";
import { useDashboard } from "../DashboardContext";
import { Icon } from "../ui";

const THEMES: { key: ThemeMode; label: string; icon: "sun" | "moon" | "settings" }[] = [
  { key: "system", label: "Sistem", icon: "settings" },
  { key: "light", label: "Terang", icon: "sun" },
  { key: "dark", label: "Gelap", icon: "moon" },
];

type WaStatus = {
  active?: boolean;
  connected?: boolean;
  reason?: string;
  groupName?: string;
  groupJid?: boolean;
  allowedSender?: string;
  areaId?: string;
  mode?: string;
  lastSyncAt?: number | null;
  lastError?: string | null;
  processedCount?: number;
  apiEnabled?: boolean;
};

const waTime = (ts: number | null | undefined) =>
  ts ? new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" }).format(new Date(ts)) + " WIB" : "Belum ada";

export function SettingsPage() {
  const d = useDashboard();
  const me = d.me;
  const scopeLabel = scopeSuffix(me?.areaIds ?? [], d.areas);
  const [wa, setWa] = useState<WaStatus | null>(null);
  const [waBusy, setWaBusy] = useState(false);

  const loadWa = useCallback(async () => {
    try {
      const res = await fetch("/api/wa/status", { cache: "no-store" });
      if (res.ok) setWa((await res.json()) as WaStatus);
    } catch {
      setWa({ active: false, reason: "Collector belum berjalan atau tidak dapat dijangkau." });
    }
  }, []);

  useEffect(() => {
    if (!me || me.role === "PIC_AREA") return;
    void loadWa();
  }, [me, loadWa]);

  async function syncWa() {
    setWaBusy(true);
    try {
      const res = await fetch("/api/wa/sync", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        d.say(body.error || "Sinkron WhatsApp gagal.", true);
      } else {
        await loadWa();
        await d.pull();
        d.say("Sinkron pesan WhatsApp selesai.");
      }
    } catch {
      d.say("Collector belum dapat dijangkau.", true);
    } finally {
      setWaBusy(false);
    }
  }

  return (
    <div className="page settings-page">
      <section className="panel profile-panel">
        <div className="profile-avatar">{(me?.name ?? "?").slice(0, 1).toUpperCase()}</div>
        <div className="profile-main">
          <h2>{me?.name ?? "—"}</h2>
          <p>@{me?.username ?? "—"} · {me ? roleLabel(me.role) : "—"}{scopeLabel ? ` · ${scopeLabel}` : ""}</p>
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

      {me && me.role !== "PIC_AREA" && (
        <section className="panel settings-group">
          <h3>Sumber tiket WhatsApp</h3>
          <div className="setting-row">
            <div className="setting-main">
              <b>Status collector</b>
              <small>
                {wa?.active
                  ? `${wa.groupName || "Grup belum terdeteksi"} · ${wa.allowedSender || "—"} · Area ${wa.areaId || "jak1"}`
                  : wa?.reason || "Memeriksa status collector…"}
              </small>
            </div>
            <span className={`pill ${wa?.active && wa.connected ? "teal" : ""}`}>
              {wa?.active ? (wa.connected ? "Terhubung" : "Putus") : "Tidak aktif"}
            </span>
          </div>
          <div className="setting-row">
            <div className="setting-main">
              <b>Sinkron pesan</b>
              <small>
                {wa?.active
                  ? `Mode ${wa.mode || "dry-run"} · Pesan terakhir ${waTime(wa.lastSyncAt)} · ${wa.processedCount ?? 0} pesan diproses`
                  : "Jalankan collector terlebih dahulu untuk menarik pesan otomatis."}
              </small>
            </div>
            <button className="btn sm" onClick={() => void syncWa()} disabled={waBusy || !wa?.active}>
              <Icon name="refresh" size={14} /> Sinkron sekarang
            </button>
          </div>
          {wa?.lastError && <div className="inline-warn">{wa.lastError}</div>}
        </section>
      )}

      <section className="panel settings-group">
        <h3>Akses & akun</h3>
        {d.canUsers && (
          <div className="setting-row">
            <div className="setting-main">
              <b>Kelola pengguna</b>
              <small>Buat akun, atur role, dan status akun.</small>
            </div>
            <Link href="/users" className="btn sm"><Icon name="users" size={14} /> Buka Pengguna</Link>
          </div>
        )}
        <div className="setting-row">
          <div className="setting-main">
            <b>Ubah password saya</b>
            <small>Masukkan password saat ini, lalu password baru minimal 8 karakter. Anda perlu masuk kembali setelah berhasil.</small>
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

      <p className="version-note">
        TRIDENT JKT · Panel operasional SLA · {process.env.NEXT_PUBLIC_APP_VERSION} · {process.env.NEXT_PUBLIC_APP_COMMIT} · build {process.env.NEXT_PUBLIC_APP_BUILD_DATE}
      </p>
    </div>
  );
}
