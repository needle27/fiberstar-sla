"use client";

import Link from "next/link";
import type { ThemeMode } from "../types";
import { roleLabel } from "@/lib/permissions";
import { areaLabel } from "@/lib/areas";
import { useDashboard } from "../DashboardContext";
import { Icon } from "../ui";

const THEMES: { key: ThemeMode; label: string; icon: "sun" | "moon" | "settings" }[] = [
  { key: "system", label: "System", icon: "settings" },
  { key: "light", label: "Light", icon: "sun" },
  { key: "dark", label: "Dark", icon: "moon" },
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
        <span className="pill teal">Active session</span>
      </section>

      <section className="panel settings-group">
        <h3>Appearance</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>Theme</b>
            <small>Follow device settings or choose a fixed theme.</small>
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
        <h3>Operations</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>SLA alerts</b>
            <small>Sound and notification at ≤1 hour, ≤30 minutes left, or over SLA.</small>
          </div>
          <button className={`btn sm${d.alertsOn ? " primary" : ""}`} onClick={() => void d.toggleAlerts()}>
            <Icon name="bell" size={14} /> {d.alertsOn ? "On" : "Off"}
          </button>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Data sync</b>
            <small>
              {d.pendingCount > 0
                ? `${d.pendingCount} changes are still in the offline queue.`
                : d.online ? "All changes are synced." : "Device offline — changes will be queued automatically."}
            </small>
          </div>
          <div className="setting-actions">
            <button className="btn sm" onClick={() => void d.flushQueue()} disabled={d.syncing}>
              <Icon name="refresh" size={14} /> Sync
            </button>
            {d.pendingCount > 0 && (
              <button className="btn sm danger" onClick={d.discardQueue}>Discard queue</button>
            )}
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Export data</b>
            <small>Download the current period ticket recap as CSV.</small>
          </div>
          <button className="btn sm" onClick={d.exportCsv}><Icon name="download" size={14} /> Download CSV</button>
        </div>
      </section>

      <section className="panel settings-group">
        <h3>Access & account</h3>
        {d.canUsers && (
          <div className="setting-row">
            <div className="setting-main">
              <b>Manage users</b>
              <small>Create accounts, assign roles, and control area access.</small>
            </div>
            <Link href="/users" className="btn sm"><Icon name="users" size={14} /> Open Users</Link>
          </div>
        )}
        <div className="setting-row">
          <div className="setting-main">
            <b>Change my password</b>
            <small>Verify the current password, then enter a new password of at least 8 characters. You will be asked to sign in again.</small>
          </div>
          <button className="btn sm" onClick={() => d.setPasswordOpen(true)}><Icon name="settings" size={14} /> Change</button>
        </div>
        <div className="setting-row">
          <div className="setting-main">
            <b>Sign out</b>
            <small>End the session on this device.</small>
          </div>
          <button className="btn sm danger" onClick={() => d.setSignOutOpen(true)}><Icon name="logout" size={14} /> Sign out</button>
        </div>
      </section>

      <section className="panel settings-group">
        <h3>App</h3>
        <div className="setting-row">
          <div className="setting-main">
            <b>Install to home screen</b>
            <small>
              {d.installed
                ? "The app is installed on this device."
                : "Faster access like a native app."}
            </small>
          </div>
          {d.installed ? (
            <span className="pill teal">Installed</span>
          ) : (
            <button className="btn sm" onClick={() => void d.triggerInstall()}>
              <Icon name="download" size={14} /> Install app
            </button>
          )}
        </div>
      </section>

      <p className="version-note">
        TRIDENT JKT · SLA operations panel · {process.env.NEXT_PUBLIC_APP_VERSION} · {process.env.NEXT_PUBLIC_APP_COMMIT} · build {process.env.NEXT_PUBLIC_APP_BUILD_DATE}
      </p>
    </div>
  );
}
