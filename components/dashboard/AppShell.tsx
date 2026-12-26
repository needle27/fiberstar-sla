"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDashboard } from "./DashboardContext";
import { Icon, type IconName } from "./ui";
import { AddTicketModal } from "./AddTicketModal";
import { BootLoader } from "./BootLoader";
import { DetailDrawer } from "./DetailDrawer";
import { ChangePasswordModal } from "./modals/ChangePasswordModal";
import { ConfirmArchiveModal, ConfirmDeleteModal, DoneModal, EditModal, HoldModal } from "./modals/IncidentModals";
import { ConfirmSignOutModal } from "./modals/SignOutModal";
import { InstallHelpModal } from "./modals/InstallHelpModal";
import { roleLabel } from "@/lib/permissions";
import { scopeSuffix } from "@/lib/areas";

type NavItem = { href: string; label: string; icon: IconName; title: string; sub: string };

const NAV: NavItem[] = [
  { href: "/", label: "Dashboard", icon: "dashboard", title: "Dashboard", sub: "Ringkasan SLA dan prioritas tindakan" },
  { href: "/tickets", label: "Tiket", icon: "ticket", title: "Tiket", sub: "Operasi SLA harian" },
  { href: "/teams", label: "Tim", icon: "team", title: "Tim", sub: "Ranking dan pengelolaan tim lapangan" },
  { href: "/users", label: "Pengguna", icon: "users", title: "Pengguna", sub: "Pengguna dan hak akses" },
  { href: "/settings", label: "Pengaturan", icon: "settings", title: "Pengaturan", sub: "Tema, alert, dan sesi" },
];

const PULL_MAX = 96;
const PULL_TRIGGER = 48;

export function AppShell({ children }: { children: React.ReactNode }) {
  const d = useDashboard();
  const pathname = usePathname();
  const router = useRouter();
  const isSuper = d.me?.role === "SUPER_ADMIN";
  const canDashboard = isSuper || d.me?.role === "LEADER_AREA" || d.me?.role === "PIC_AREA";
  const navItems = NAV.filter((n) => (n.href !== "/" || canDashboard) && (n.href !== "/users" || d.canUsers));
  const current = navItems.find((n) => n.href === pathname) ?? navItems.find((n) => n.href === "/tickets") ?? navItems[0];
  const [pullHeight, setPullHeight] = useState(0);
  const pullPx = useRef(0);

  const sync = d.pendingCount > 0
    ? { label: d.syncing ? "Sinkron…" : `Antrean (${d.pendingCount})`, off: true }
    : { label: d.online ? "Online" : "Offline", off: !d.online };

  const flush = useCallback(() => { void d.flushQueue(); void d.pull(); }, [d]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName) || el?.isContentEditable;
      if (e.key === "Escape") {
        if (d.detailId) d.setDetailId(null);
        else if (d.addOpen) d.setAddOpen(false);
        else if (d.holdTarget) d.setHoldTarget(null);
        else if (d.doneTarget) d.setDoneTarget(null);
        else if (d.editTarget) d.setEditTarget(null);
        else if (d.permanentDeleteTarget) d.setPermanentDeleteTarget(null);
        else if (d.deleteTarget) d.setDeleteTarget(null);
        else if (d.passwordOpen) d.setPasswordOpen(false);
        else if (d.installHelpOpen) d.setInstallHelpOpen(false);
        else if (d.signOutOpen) d.setSignOutOpen(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        const search = document.querySelector<HTMLInputElement>("[data-global-search]");
        if (search) { search.focus(); search.select(); }
        else router.push("/tickets");
      } else if (e.key.toLowerCase() === "n" && d.canTicket) {
        e.preventDefault();
        d.setAddOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [d, pathname, router]);

  useEffect(() => {
    let startY: number | null = null;
    const reset = () => { startY = null; pullPx.current = 0; setPullHeight(0); };
    const onStart = (e: TouchEvent) => {
      if (window.scrollY > 0 || e.touches.length !== 1) return;
      if (document.querySelector(".overlay, [role=\"dialog\"]")) return;
      for (let el = e.target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) return;
      }
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || window.scrollY > 0) { reset(); return; }
      const px = Math.min(PULL_MAX, Math.round(dy * 0.5));
      pullPx.current = px;
      setPullHeight(px);
    };
    const onEnd = () => {
      const px = pullPx.current;
      reset();
      if (px < PULL_TRIGGER) return;
      d.say("Memuat ulang data…");
      if (d.pendingCount > 0) void d.flushQueue();
      else void d.pull();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", reset);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, [d]);

  const scopeLabel = scopeSuffix(d.me?.areaIds ?? [], d.areas);

  const logo = (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v18" />
        <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
        <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
      </svg>
    </span>
  );

  return (
    <div className="app-shell">
      {pullHeight > 0 && (
        <div className="ptr" style={{ height: pullHeight }}>
          <span className={`ptr-ico${pullHeight >= PULL_TRIGGER ? " ready" : ""}`}>↓</span>
          {pullHeight >= PULL_TRIGGER ? "Lepas untuk memuat ulang" : "Tarik ke bawah untuk memuat ulang"}
        </div>
      )}

      <aside className="sidebar">
        <Link href="/" className="side-brand" aria-label="TRIDENT JKT, ke Dashboard">{logo}<span>TRIDENT <b>JKT</b></span></Link>
        <nav className="side-nav" aria-label="Navigasi utama">
          {navItems.map((n) => {
            const active = pathname === n.href;
            return (
              <Link key={n.href} href={n.href} className={`side-item${active ? " on" : ""}`}>
                <Icon name={n.icon} size={19} />
                <span>{n.label}</span>
                {active && <i className="side-active" />}
              </Link>
            );
          })}
        </nav>
        <div className="side-foot">
          <div className="side-user">
            <span className="side-avatar">{(d.me?.name ?? "?").slice(0, 1).toUpperCase()}</span>
            <span className="side-user-meta">
              <b>{d.me?.name ?? "—"}</b>
              <small>{d.me ? roleLabel(d.me.role) : "—"}{scopeLabel ? ` · ${scopeLabel}` : ""}</small>
            </span>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="mobile-header">
          <Link href="/" className="mh-brand" aria-label="TRIDENT JKT, ke Dashboard">
            {logo}
            <span className="mh-text">
              <b className="mh-title">TRIDENT JKT</b>
              <small className="mh-motto">Jakarta Raya — Do Better</small>
            </span>
          </Link>
          <button type="button" className="sync-state" onClick={() => void d.flushQueue()} title="Sinkronkan sekarang">
            <i className={`dot${sync.off ? " off" : ""}`} /> {sync.label}
          </button>
        </header>

        <header className="topbar">
          <div className="tb-title">
            <h1>{current.title}</h1>
            <p>{current.sub}</p>
          </div>
          <div className="tb-right">
            <span className="badge-role">{d.me ? roleLabel(d.me.role) : "—"}{scopeLabel ? ` · ${scopeLabel}` : ""}</span>
            {!d.installed && (
              <button className="btn" onClick={() => void d.triggerInstall()}>
                <Icon name="download" size={15} /> Pasang aplikasi
              </button>
            )}
            <button className="sync-state" onClick={() => void d.flushQueue()} title="Sinkronkan sekarang">
              <i className={`dot${sync.off ? " off" : ""}`} /> {sync.label}
            </button>
            {d.canTicket && (
              <button className="btn primary" onClick={() => d.setAddOpen(true)}>
                <Icon name="plus" size={16} /> Tambah tiket
              </button>
            )}
          </div>
        </header>

        <main className="content">{children}</main>
      </div>

      {d.toast && (
        <div className={`toast${d.toast.err ? " err" : ""}`} role="status" aria-live="polite">
          <span className="toast-ico" aria-hidden="true">{logo}</span>
          <div className="toast-body">
            <div className="toast-head">
              <b>TRIDENT JKT</b>
              <span>{d.toast.err ? "Gagal" : "Berhasil"}</span>
            </div>
            <span className="toast-msg">{d.toast.msg}</span>
            {d.toast.action && (
              <span className="toast-actions">
                <button onClick={() => { d.toast?.action?.run(); d.dismissToast(); }}>{d.toast.action.label}</button>
              </span>
            )}
            {d.toast.err && d.pendingCount > 0 && (
              <span className="toast-actions">
                <button onClick={() => void d.flushQueue()}>Coba lagi</button>
                <button onClick={d.discardQueue}>Hapus antrean</button>
              </span>
            )}
          </div>
          <button className="toast-x" onClick={d.dismissToast} aria-label="Tutup pesan"><Icon name="close" size={13} /></button>
        </div>
      )}

      <nav className={`bottom-nav${canDashboard ? "" : " no-dashboard"}`} aria-label="Navigasi bawah">
        {canDashboard && (
          <Link href="/" className={`bn-item${pathname === "/" ? " on" : ""}`}>
            <Icon name="dashboard" size={21} /><span>Dashboard</span>
          </Link>
        )}
        <Link href="/tickets" className={`bn-item${pathname === "/tickets" ? " on" : ""}`}>
          <Icon name="ticket" size={21} /><span>Tiket</span>
        </Link>
        {d.canTicket ? (
          <button className="bn-add" onClick={() => d.setAddOpen(true)} aria-label="Tambah tiket">
            <Icon name="plus" size={22} />
          </button>
        ) : (
          <button className="bn-add" onClick={flush} aria-label="Muat ulang data">
            <Icon name="refresh" size={21} />
          </button>
        )}
        <Link href="/teams" className={`bn-item${pathname === "/teams" ? " on" : ""}`}>
          <Icon name="team" size={21} /><span>Tim</span>
        </Link>
        <Link href="/settings" className={`bn-item${pathname === "/settings" ? " on" : ""}`}>
          <Icon name="settings" size={21} /><span>Pengaturan</span>
        </Link>
      </nav>

      <AddTicketModal />
      <DetailDrawer />
      {d.holdTarget && (
        <HoldModal incident={d.holdTarget} onClose={() => d.setHoldTarget(null)} onConfirm={(reason) => d.startHold(d.holdTarget!.id, reason)} />
      )}
      {d.doneTarget && (
        <DoneModal incident={d.doneTarget} onClose={() => d.setDoneTarget(null)} onConfirm={(details) => d.completeTicket(d.doneTarget!.id, details)} />
      )}
      {d.editTarget && (
        <EditModal
          incident={d.editTarget}
          teams={d.teams}
          areas={d.areas}
          canReassignArea={d.me?.role === "SUPER_ADMIN"}
          onClose={() => d.setEditTarget(null)}
          onSave={d.saveEdit}
        />
      )}
      {d.deleteTarget && (
        <ConfirmArchiveModal
          incident={d.deleteTarget}
          onClose={() => d.setDeleteTarget(null)}
          onConfirm={() => {
            const id = d.deleteTarget!.id;
            d.setDeleteTarget(null);
            d.remove([id], `Tiket ${d.items.find((x) => x.id === id)?.ticket ?? id} diarsipkan.`);
          }}
        />
      )}
      {d.permanentDeleteTarget && (
        <ConfirmDeleteModal
          incident={d.permanentDeleteTarget}
          onClose={() => d.setPermanentDeleteTarget(null)}
          onConfirm={() => {
            const id = d.permanentDeleteTarget!.id;
            d.setPermanentDeleteTarget(null);
            d.deleteTickets([id]);
          }}
        />
      )}
      {d.passwordOpen && d.me && (
        <ChangePasswordModal username={d.me.username} onClose={() => d.setPasswordOpen(false)} onError={(msg) => d.say(msg, true)} />
      )}
      {d.installHelpOpen && <InstallHelpModal onClose={() => d.setInstallHelpOpen(false)} />}
      {d.signOutOpen && (
        <ConfirmSignOutModal onClose={() => d.setSignOutOpen(false)} onConfirm={() => { d.setSignOutOpen(false); void d.logout(); }} />
      )}
      <BootLoader />
    </div>
  );
}
