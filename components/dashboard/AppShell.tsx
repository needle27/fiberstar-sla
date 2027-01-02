"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { prepareRefreshChime } from "./alerts";
import { readPref, writePref } from "./storage";
import { ModalPresence, usePresence } from "./useDialog";
import { useDashboard, useOverlay, useOverlayActions } from "./DashboardContext";
import { BrandMark, Icon, type IconName } from "./ui";
import { AddTicketModal } from "./AddTicketModal";
import { BootLoader } from "./BootLoader";
import { DetailDrawer } from "./DetailDrawer";
import { ChangePasswordModal } from "./modals/ChangePasswordModal";
import { ConfirmArchiveModal, ConfirmDeleteModal, DoneModal, EditModal, HoldModal } from "./modals/IncidentModals";
import { ConfirmSignOutModal } from "./modals/SignOutModal";
import { InstallHelpModal } from "./modals/InstallHelpModal";
import { roleLabel } from "@/lib/permissions";
import { areaLabel } from "@/lib/areas";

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
const PTR_HEIGHT = 44;
const PTR_SUCCESS_MS = 1400;
const PTR_ERROR_MS = 2600;

type PullPhase = "pull" | "ready" | "refreshing" | "success" | "error";
const PTR_LABEL: Record<PullPhase, string> = {
  pull: "Tarik ke bawah untuk memperbarui data",
  ready: "Lepas untuk memperbarui data",
  refreshing: "Memperbarui data…",
  success: "Data berhasil diperbarui.",
  error: "Gagal memperbarui data. Coba lagi.",
};
const PTR_CLASS: Record<PullPhase, string> = {
  pull: "is-pull",
  ready: "is-ready",
  refreshing: "is-refreshing",
  success: "is-success",
  error: "is-error",
};

/**
 * Isolasi seluruh toast, drawer, dan modal ke komponen tersendiri sehingga
 * perubahan OverlayContext tidak me-rerender sidebar/topbar/halaman utama.
 */
function AppOverlays() {
  const d = useDashboard();
  const o = useOverlay();
  const toast = usePresence(Boolean(o.toast));

  return (
    <>
      {toast.mounted && o.toast && (
        <div className={`toast${o.toast.err ? " err" : ""}${toast.active ? "" : " is-leaving"}`} role="status" aria-live="polite">
          <span className="toast-ico" aria-hidden="true"><BrandMark /></span>
          <div className="toast-body">
            <div className="toast-head">
              <b>TRIDENT JKT</b>
              <span>{o.toast.err ? "Gagal" : "Berhasil"}</span>
            </div>
            <span className="toast-msg">{o.toast.msg}</span>
            {o.toast.action && (
              <span className="toast-actions">
                <button onClick={() => { o.toast?.action?.run(); o.dismissToast(); }}>{o.toast.action.label}</button>
              </span>
            )}
            {o.toast.err && d.pendingCount > 0 && (
              <span className="toast-actions">
                <button onClick={() => void d.flushQueue()}>Coba lagi</button>
                <button onClick={d.discardQueue}>Hapus antrean</button>
              </span>
            )}
          </div>
          <button className="toast-x" onClick={o.dismissToast} aria-label="Tutup pesan"><Icon name="close" size={13} /></button>
        </div>
      )}

      <Suspense fallback={null}>
        <AddTicketModal />
      </Suspense>
      <DetailDrawer />
      <ModalPresence value={o.holdTarget}>
        {(incident) => (
          <HoldModal
            incident={incident}
            onClose={() => o.setHoldTarget(null)}
            onConfirm={(reason) => d.startHold(incident.id, reason)}
          />
        )}
      </ModalPresence>
      <ModalPresence value={o.doneTarget}>
        {(incident) => (
          <DoneModal
            incident={incident}
            onClose={() => o.setDoneTarget(null)}
            onConfirm={(details) => d.completeTicket(incident.id, details)}
          />
        )}
      </ModalPresence>
      <ModalPresence value={o.editTarget}>
        {(incident) => (
          <EditModal
            incident={incident}
            teams={d.teams}
            areas={d.areas}
            canReassignArea={d.me?.role === "SUPER_ADMIN"}
            onClose={() => o.setEditTarget(null)}
            onSave={d.saveEdit}
          />
        )}
      </ModalPresence>
      <ModalPresence value={o.archiveTarget}>
        {(incident) => (
          <ConfirmArchiveModal
            incident={incident}
            onClose={() => o.setArchiveTarget(null)}
            onConfirm={() => {
              o.setArchiveTarget(null);
              d.remove([incident.id], `Tiket ${incident.ticket || incident.id} diarsipkan.`);
            }}
          />
        )}
      </ModalPresence>
      <ModalPresence value={o.permanentDeleteTarget}>
        {(incident) => (
          <ConfirmDeleteModal
            incident={incident}
            onClose={() => o.setPermanentDeleteTarget(null)}
            onConfirm={() => {
              o.setPermanentDeleteTarget(null);
              d.deleteTickets([incident.id]);
            }}
          />
        )}
      </ModalPresence>
      <ModalPresence value={o.passwordOpen && d.me ? d.me : null}>
        {(me) => (
          <ChangePasswordModal username={me.username} onClose={() => o.setPasswordOpen(false)} onError={(msg) => o.say(msg, true)} />
        )}
      </ModalPresence>
      <ModalPresence value={o.installHelpOpen ? true : null}>
        {() => <InstallHelpModal onClose={() => o.setInstallHelpOpen(false)} />}
      </ModalPresence>
      <ModalPresence value={o.signOutOpen ? true : null}>
        {() => <ConfirmSignOutModal onClose={() => o.setSignOutOpen(false)} onConfirm={() => { o.setSignOutOpen(false); void d.logout(); }} />}
      </ModalPresence>
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const pathname = usePathname();
  const router = useRouter();
  const isSuper = d.me?.role === "SUPER_ADMIN";
  const canDashboard = isSuper || d.me?.role === "LEADER_AREA" || d.me?.role === "PIC_AREA";
  const navItems = NAV.filter((n) => (n.href !== "/" || canDashboard) && (n.href !== "/users" || d.canUsers));
  const current = navItems.find((n) => n.href === pathname) ?? navItems.find((n) => n.href === "/tickets") ?? navItems[0];
  const [ptr, setPtr] = useState<{ phase: PullPhase; height: number } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pullPx = useRef(0);
  const refreshingRef = useRef(false);
  const ptrTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    setSidebarCollapsed(readPref("trident_sidebar_collapsed_v1") === "1");
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((v) => {
      const next = !v;
      writePref("trident_sidebar_collapsed_v1", next ? "1" : "0");
      return next;
    });
  }, []);

  const pendingUsers = useMemo(() => d.users.filter((u) => !u.active).length, [d.users]);

  const sync = d.pendingCount > 0
    ? { label: d.syncing ? "Sinkron…" : `Antrean (${d.pendingCount})`, off: true }
    : { label: d.online ? "Online" : "Offline", off: !d.online };

  const flush = useCallback(() => { void d.flushQueue(); void d.pull(); }, [d.flushQueue, d.pull]);

  // Simpan referensi terbaru agar 5 global listener hanya dipasang sekali saat mount.
  const latestRef = useRef({
    canTicket: d.canTicket,
    pendingCount: d.pendingCount,
    flushQueue: d.flushQueue,
    pull: d.pull,
    say: overlay.say,
    setAddOpen: overlay.setAddOpen,
    router,
  });
  latestRef.current = {
    canTicket: d.canTicket,
    pendingCount: d.pendingCount,
    flushQueue: d.flushQueue,
    pull: d.pull,
    say: overlay.say,
    setAddOpen: overlay.setAddOpen,
    router,
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName ?? "") || el?.isContentEditable;
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      // Jangan picu shortcut global ketika modal <dialog> sedang terbuka.
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "/") {
        e.preventDefault();
        const search = document.querySelector<HTMLInputElement>("[data-global-search]");
        if (search) { search.focus(); search.select(); }
        else latestRef.current.router.push("/tickets");
      } else if (e.key.toLowerCase() === "n" && latestRef.current.canTicket) {
        e.preventDefault();
        latestRef.current.setAddOpen(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let startY: number | null = null;
    const collapse = () => setPtr(prev => prev && { ...prev, height: 0 });
    const cancel = () => {
      startY = null;
      pullPx.current = 0;
      if (!refreshingRef.current) collapse();
    };
    const onStart = (e: TouchEvent) => {
      if (refreshingRef.current || window.scrollY > 0 || e.touches.length !== 1) return;
      if (document.querySelector("dialog[open], .overlay")) return;
      for (let el = e.target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight) return;
      }
      clearTimeout(ptrTimer.current);
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || window.scrollY > 0) { cancel(); return; }
      const px = Math.min(PULL_MAX, Math.round(dy * 0.5));
      pullPx.current = px;
      setPtr({ phase: px >= PULL_TRIGGER ? "ready" : "pull", height: px });
    };
    const onEnd = () => {
      if (startY === null) return;
      const px = pullPx.current;
      startY = null;
      pullPx.current = 0;
      if (refreshingRef.current) return;
      if (px < PULL_TRIGGER) { collapse(); return; }
      const cur = latestRef.current;
      refreshingRef.current = true;
      clearTimeout(ptrTimer.current);
      const playChime = prepareRefreshChime();
      setPtr({ phase: "refreshing", height: PTR_HEIGHT });
      void (async () => {
        let phase: PullPhase = "error";
        try {
          const ok = cur.pendingCount > 0 ? await cur.flushQueue() : await cur.pull();
          phase = ok ? "success" : "error";
        } catch {
          phase = "error";
        } finally {
          refreshingRef.current = false;
        }
        setPtr({ phase, height: PTR_HEIGHT });
        if (phase === "success") playChime();
        ptrTimer.current = setTimeout(collapse, phase === "success" ? PTR_SUCCESS_MS : PTR_ERROR_MS);
      })();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", cancel);
    return () => {
      clearTimeout(ptrTimer.current);
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", cancel);
    };
  }, []);

  const scopeLabel = areaLabel(d.me?.areaIds ?? [], d.areas);

  return (
    <div className={`app-shell${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
      {ptr && (
        <div
          className={`ptr ${PTR_CLASS[ptr.phase]}`}
          style={{ height: ptr.height }}
          aria-hidden={ptr.height === 0}
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === "height" && !ptr.height) setPtr(null);
          }}
          role={ptr.phase === "pull" || ptr.phase === "ready" ? undefined : "status"}
          aria-live={ptr.phase === "pull" || ptr.phase === "ready" ? "off" : "polite"}
        >
          {ptr.phase === "pull" || ptr.phase === "ready" ? (
            <span className={`ptr-ico${ptr.phase === "ready" ? " ready" : ""}`} aria-hidden="true">↓</span>
          ) : ptr.phase === "refreshing" ? (
            <span className="ptr-spin" aria-hidden="true" />
          ) : ptr.phase === "success" ? (
            <span className="ptr-ico" aria-hidden="true"><Icon name="check" size={14} /></span>
          ) : (
            <span className="ptr-ico" aria-hidden="true"><Icon name="close" size={13} /></span>
          )}
          {PTR_LABEL[ptr.phase]}
        </div>
      )}

      <aside className="sidebar">
        <div className="side-top">
          <Link href="/" className="side-brand" aria-label="TRIDENT JKT, ke Dashboard" title="TRIDENT JKT"><BrandMark /><span className="side-brand-text">TRIDENT <b>JKT</b></span></Link>
          <button
            type="button"
            className="sidebar-toggle side-toggle"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Tampilkan sidebar" : "Sembunyikan sidebar"}
            aria-pressed={!sidebarCollapsed}
            title={sidebarCollapsed ? "Tampilkan sidebar" : "Sembunyikan sidebar"}
          >
            <Icon name="list" size={18} />
          </button>
        </div>
        <nav className="side-nav" aria-label="Navigasi utama">
          {navItems.map((n) => {
            const active = pathname === n.href;
            return (
              <Link key={n.href} href={n.href} className={`side-item${active ? " on" : ""}`} title={n.label} aria-label={n.label}>
                <Icon name={n.icon} size={19} />
                <span className="side-item-label">{n.label}</span>
                {n.href === "/users" && pendingUsers > 0 && (
                  <span className="nav-badge mono" title={`${pendingUsers} akun menunggu aktivasi`}>{pendingUsers}</span>
                )}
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
              <small>{d.me ? roleLabel(d.me.role) : "—"} · {scopeLabel}</small>
            </span>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="mobile-header">
          <Link href="/" className="mh-brand" aria-label="TRIDENT JKT, ke Dashboard">
            <BrandMark />
            <span className="mh-text">
              <b className="mh-title">TRIDENT JKT</b>
              <small className="mh-motto">Jakarta Raya — Do Better</small>
            </span>
          </Link>
          <div className="mh-actions">
            {d.canUsers && (
              <Link
                href="/users"
                className={`mh-users${pathname === "/users" ? " on" : ""}`}
                aria-label={pendingUsers > 0 ? `Pengguna (${pendingUsers} menunggu aktivasi)` : "Pengguna"}
                title={pendingUsers > 0 ? `Pengguna · ${pendingUsers} menunggu aktivasi` : "Kelola pengguna"}
              >
                <Icon name="users" size={17} />
                {pendingUsers > 0 && <span className="nav-badge mono">{pendingUsers}</span>}
              </Link>
            )}
            <button type="button" className="sync-state" onClick={() => void d.flushQueue()} title="Sinkronkan sekarang">
              <i className={`dot${sync.off ? " off" : ""}`} /> {sync.label}
            </button>
          </div>
        </header>

        <header className="topbar">
          <div className="tb-title">
            <h1>{current.title}</h1>
            <p>{current.sub}</p>
          </div>
          <div className="tb-right">
            <span className="badge-role">{d.me ? roleLabel(d.me.role) : "—"} · {scopeLabel}</span>
            {!d.installed && (
              <button className="btn" onClick={() => void d.triggerInstall()}>
                <Icon name="download" size={15} /> Pasang aplikasi
              </button>
            )}
            <button className="sync-state" onClick={() => void d.flushQueue()} title="Sinkronkan sekarang">
              <i className={`dot${sync.off ? " off" : ""}`} /> {sync.label}
            </button>
            {d.canTicket && (
              <button className="btn primary" onClick={() => overlay.setAddOpen(true)}>
                <Icon name="plus" size={16} /> Tambah tiket
              </button>
            )}
          </div>
        </header>

        <main className="content">{children}</main>
      </div>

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
          <button className="bn-add" onClick={() => overlay.setAddOpen(true)} aria-label="Tambah tiket">
            <Icon name="plus" size={22} />
          </button>
        ) : (
          <button className="bn-add" onClick={flush} aria-label="Perbarui data">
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

      <AppOverlays />
      <BootLoader />
    </div>
  );
}
