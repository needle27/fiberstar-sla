"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Incident, Team } from "@/lib/types";
import {
  badge, countdown, elapsedLabel, fmtWIB, isCritical, isLate, isOverdue,
  isWarning, progress, toMapsLink, toWaLink,
} from "@/lib/sla";
import { useLiveNow } from "./useLiveNow";
import { usePresence } from "./useDialog";
import { Icon } from "./ui";
import { useDashboard, useOverlayActions } from "./DashboardContext";
import { canDeleteTickets } from "@/lib/permissions";
import { formatTeamDisplay, splitTeamCodes } from "@/lib/teams";

/** Tone warna status: merah hanya untuk tiket running yang Over SLA. */
export function ticketTone(i: Incident, now: number): "done" | "hold" | "over" | "warn" | "ok" {
  if (i.isArchived || i.isResolved) return "done";
  if (i.isPaused) return "hold";
  if (isOverdue(i, now)) return "over";
  if (isCritical(i, now) || isWarning(i, now)) return "warn";
  return "ok";
}

function statusLabel(i: Incident, now: number) {
  if (i.isArchived) return "ARCHIVED";
  if (i.isResolved) return "DONE";
  if (i.isPaused) return isOverdue(i, now) ? "HOLD · OVER SLA" : "HOLD";
  if (isOverdue(i, now)) return "OVER SLA";
  if (isCritical(i, now)) return "≤1 JAM";
  return badge(i, now);
}

type Props = {
  i: Incident;
  onOpen: (id: string) => void;
  teamMap: ReadonlyMap<string, Team>;
  canTicket: boolean;
  copyFollowUp: (i: Incident) => Promise<void>;
  toggleArchive: (id: string) => void;
};

function OverflowMenu({ i, anchor, onClose, closing }: { i: Incident; anchor: HTMLElement | null; onClose: () => void; closing?: boolean }) {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // Menu dirender lewat portal agar tidak terpotong kartu lain atau tertutup
  // bottom nav; posisi dihitung dari tombol pemicu dan dibalik ke atas bila
  // ruang di bawah layar tidak cukup.
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      if (!el || !anchor) return;
      const menu = el.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      const pad = 8;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const left = Math.max(pad, Math.min(a.right - menu.width, vw - menu.width - pad));
      let top = a.bottom + 6;
      if (top + menu.height > vh - pad) top = Math.max(pad, a.top - menu.height - 6);
      setPos({ top, left });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  useEffect(() => {
    // Fokus awal ke aksi pertama saat popover terbuka.
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (anchor?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
      anchor?.focus();
    };
    // Ditunda satu tick: klik yang membuka menu tidak boleh langsung menutupnya.
    const id = window.setTimeout(() => document.addEventListener("click", onDown), 0);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("click", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchor, onClose]);

  const item = (label: string, icon: Parameters<typeof Icon>[0]["name"], fn: () => void, danger = false) => (
    <button
      type="button"
      className={`menu-item${danger ? " danger" : ""}`}
      onClick={() => {
        anchor?.focus();
        onClose();
        fn();
      }}
    >
      <Icon name={icon} size={15} /> {label}
    </button>
  );

  return createPortal(
    <div
      className={`overflow-menu${closing ? " is-closing" : ""}`}
      ref={ref}
      role="group"
      aria-label={`Aksi tiket ${i.ticket}`}
      style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
      onClick={(e) => e.stopPropagation()}
    >
      {!i.isResolved ? (
        item(i.isPaused ? "Lanjutkan SLA" : "Hold tiket", i.isPaused ? "play" : "pause", () =>
          i.isPaused ? d.resumeHold(i.id) : overlay.setHoldTarget(i)
        )
      ) : (
        item("Buka kembali", "refresh", () => d.toggleResolve(i.id))
      )}
      {item("Edit tiket", "edit", () => overlay.setEditTarget(i))}
      {d.me && canDeleteTickets(d.me.role) && item("Hapus permanen", "trash", () => overlay.setPermanentDeleteTarget(i), true)}
      {i.isResolved || i.isArchived
        ? item(i.isArchived ? "Pulihkan dari arsip" : "Arsipkan tiket", "archive", () => d.toggleArchive(i.id))
        : item("Arsipkan tiket", "archive", () => overlay.setArchiveTarget(i))}
    </div>,
    document.body,
  );
}

export const TicketRow = memo(function TicketRow({
  i,
  onOpen,
  teamMap,
  canTicket,
  copyFollowUp,
  toggleArchive,
}: Props) {
  const live = !i.isResolved && !i.isArchived && !i.isPaused;
  const now = useLiveNow(live);
  const overlay = useOverlayActions();
  const [menu, setMenu] = useState(false);
  const menuPresence = usePresence(menu, 140);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  const t = ticketTone(i, now);
  const late = i.isResolved && isLate(i, now);
  const done = i.isResolved || i.isArchived;
  const wa = toWaLink(i.contact);
  const maps = toMapsLink(i.address, i.location);
  const teamCodes = splitTeamCodes(i.tim);
  const formattedTeam = teamCodes.length ? formatTeamDisplay(i.tim, teamMap) : "";
  const teamText = formattedTeam || "Belum ada tim";
  const teamTitle = formattedTeam || undefined;

  return (
    <div className={`ticket-row t-${t}${done ? " is-done" : ""}`}>
      <span className="tr-rail" aria-hidden="true" />
      <button type="button" className="tr-stretch" onClick={() => onOpen(i.id)} aria-label={`Buka detail tiket ${i.ticket}`} />
      <div className="tr-main">
        <div className="tr-line1">
          <span className="tr-ticket mono">{i.ticket}</span>
          <span className={`status-badge b-${t}`}>{statusLabel(i, now)}</span>
          {late && <span className="late-note">OVER SLA</span>}
          {i.isPaused && i.holdReason && <span className="tr-hold" title={i.holdReason}>{i.holdReason}</span>}
        </div>
        <div className="tr-title">{i.title}</div>
        <div className="tr-sub">
          <span>{i.location}</span><span className="sep">·</span>
          <span title={teamTitle}>{teamText}</span><span className="sep">·</span>
          <span>{i.pic !== "-" ? i.pic : "Belum ada PIC"}</span><span className="sep">·</span>
          <span>{i.areaId?.toUpperCase() ?? "Belum ada area"}</span>
        </div>
        <div className="tr-sub muted">
          <span>Dibuka {fmtWIB(i.openedAt)}</span><span className="sep">·</span>
          <span>SLA {i.slaHours} jam</span><span className="sep">·</span>
          <span>Berjalan {elapsedLabel(i, now)}</span>
          {i.isResolved && i.resolvedAt && <><span className="sep">·</span><span>Done {fmtWIB(i.resolvedAt)}</span></>}
        </div>
      </div>
      <div className="tr-right">
        <div className={`tr-timer mono${done ? " is-done" : ""}`}>{countdown(i, now)}</div>
        <div className="tr-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="btn sm primary"
            onClick={() => copyFollowUp(i)}
            title="Salin pesan follow-up WhatsApp"
          >
            <Icon name="chat" size={14} /> <span>FU WA</span>
          </button>
          {canTicket && (
            <>
              <button
                className="btn sm"
                onClick={() => (i.isResolved ? toggleArchive(i.id) : overlay.setDoneTarget(i))}
                title={i.isResolved ? (i.isArchived ? "Pulihkan dari arsip" : "Arsipkan") : "Tandai Done"}
              >
                <Icon name={i.isResolved ? "archive" : "check"} size={14} />
                <span>{i.isResolved ? (i.isArchived ? "Pulihkan" : "Arsipkan") : "Done"}</span>
              </button>
              <div className="menu-wrap">
                <button ref={menuBtn} className="btn sm icon-only" onClick={() => setMenu((v) => !v)} aria-label="Aksi lainnya" aria-expanded={menu}>
                  <Icon name="more" size={16} />
                </button>
                {menuPresence.mounted && <OverflowMenu i={i} anchor={menuBtn.current} onClose={closeMenu} closing={!menuPresence.active} />}
              </div>
            </>
          )}
        </div>
      </div>
      {(wa || maps) && (
        <div className="tr-links" onClick={(e) => e.stopPropagation()}>
          {wa && <a className="ext-link" href={wa} target="_blank" rel="noreferrer">WA</a>}
          {maps && <a className="ext-link" href={maps} target="_blank" rel="noreferrer">Maps</a>}
        </div>
      )}
    </div>
  );
});

export const TicketCard = memo(function TicketCard({
  i,
  onOpen,
  teamMap,
  canTicket,
  copyFollowUp,
  toggleArchive,
}: Props) {
  const live = !i.isResolved && !i.isArchived && !i.isPaused;
  const now = useLiveNow(live);
  const overlay = useOverlayActions();
  const [menu, setMenu] = useState(false);
  const menuPresence = usePresence(menu, 140);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  const t = ticketTone(i, now);
  const done = i.isResolved || i.isArchived;
  const late = i.isResolved && isLate(i, now);
  const wa = toWaLink(i.contact);
  const maps = toMapsLink(i.address, i.location);
  const teamCodes = splitTeamCodes(i.tim);
  const formattedTeam = teamCodes.length ? formatTeamDisplay(i.tim, teamMap) : "";
  const teamText = formattedTeam || "—";
  const teamTitle = formattedTeam || undefined;

  return (
    <div className={`ticket-card t-${t}${done ? " is-done" : ""}`}>
      <span className="tr-rail" aria-hidden="true" />
      <button type="button" className="tr-stretch" onClick={() => onOpen(i.id)} aria-label={`Buka detail tiket ${i.ticket}`} />
      <div className="tc-head">
        <span className="tr-ticket mono">{i.ticket}</span>
        <span className={`status-badge b-${t}`}>{statusLabel(i, now)}</span>
      </div>
      <div className="tc-title">{i.title}</div>
      <div className={`tc-timer mono${done ? " is-done" : ""}`}>{countdown(i, now)}</div>
      <div className="tc-meter"><i style={{ width: `${Math.round(progress(i, now) * 100)}%` }} /></div>
      <div className="tc-meta">
        <span>Lokasi</span><b title={i.location}>{i.location}</b>
        <span>Device</span><b title={i.device}>{i.device}</b>
        <span>Tim / PIC</span><b title={teamTitle}>{teamText} · {i.pic !== "-" ? i.pic : "—"}</b>
        <span>Area</span><b>{i.areaId?.toUpperCase() ?? "—"}</b>
        <span>Dibuka</span><b>{fmtWIB(i.openedAt)}</b>
      </div>
      {late && <div className="late-note block">Done over SLA (tetap dihitung di KPI)</div>}
      {(wa || maps) && (
        <div className="tc-links" onClick={(e) => e.stopPropagation()}>
          {wa && <a className="ext-link" href={wa} target="_blank" rel="noreferrer">WA</a>}
          {maps && <a className="ext-link" href={maps} target="_blank" rel="noreferrer">Maps</a>}
        </div>
      )}
      {i.isPaused && i.holdReason && <div className="tr-hold block" title={i.holdReason}>Hold: {i.holdReason}</div>}
      <div className="tc-actions" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm primary" onClick={() => copyFollowUp(i)}>
          <Icon name="chat" size={14} /> <span>FU WA</span>
        </button>
        {canTicket && (
          <>
            <button className="btn sm" onClick={() => (i.isResolved ? toggleArchive(i.id) : overlay.setDoneTarget(i))}>
              <Icon name={i.isResolved ? "archive" : "check"} size={14} />
              <span>{i.isResolved ? (i.isArchived ? "Pulihkan" : "Arsipkan") : "Done"}</span>
            </button>
            <div className="menu-wrap">
              <button ref={menuBtn} className="btn sm icon-only" onClick={() => setMenu((v) => !v)} aria-label="Aksi lainnya" aria-expanded={menu}>
                <Icon name="more" size={16} />
              </button>
              {menuPresence.mounted && <OverflowMenu i={i} anchor={menuBtn.current} onClose={closeMenu} closing={!menuPresence.active} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
});
