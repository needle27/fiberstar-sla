"use client";

import { useEffect, useRef, useState } from "react";
import type { Incident } from "@/lib/types";
import {
  badge, countdown, elapsedLabel, fmtWIB, isCritical, isLate, isOverdue,
  isWarning, progress, toMapsLink, toWaLink,
} from "@/lib/sla";
import { useLiveNow } from "./useLiveNow";
import { Icon } from "./ui";
import { useDashboard } from "./DashboardContext";
import { canDeleteTickets } from "@/lib/permissions";

/** Status untuk WARN warna: merah HANYA untuk tiket aktif yang breach. */
export function ticketTone(i: Incident, now: number): "done" | "hold" | "over" | "warn" | "ok" {
  if (i.isArchived || i.isResolved) return "done";
  if (i.isPaused) return "hold";
  if (isOverdue(i, now)) return "over";
  if (isCritical(i, now) || isWarning(i, now)) return "warn";
  return "ok";
}

function statusLabel(i: Incident, now: number) {
  if (i.isArchived) return "ARCHIVED";
  if (i.isResolved) return isLate(i, now) ? "DONE · OVER SLA" : "DONE";
  if (i.isPaused) return isOverdue(i, now) ? "HOLD · OVER SLA" : "HOLD";
  if (isOverdue(i, now)) return "OVER SLA";
  if (isCritical(i, now)) return "≤1 HOUR";
  return badge(i, now);
}

type Props = { i: Incident; onOpen: () => void };

function OverflowMenu({ i, onClose }: { i: Incident; onClose: () => void }) {
  const d = useDashboard();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);

  const item = (label: string, icon: Parameters<typeof Icon>[0]["name"], fn: () => void, danger = false) => (
    <button
      type="button"
      className={`menu-item${danger ? " danger" : ""}`}
      onClick={() => { onClose(); fn(); }}
    >
      <Icon name={icon} size={15} /> {label}
    </button>
  );

  return (
    <div className="overflow-menu" ref={ref} role="menu" onClick={(e) => e.stopPropagation()}>
      {!i.isResolved ? (
        item(i.isPaused ? "Resume SLA" : "Hold ticket", i.isPaused ? "play" : "pause", () =>
          i.isPaused ? d.resumeHold(i.id) : d.setHoldTarget(i)
        )
      ) : (
        item("Reopen", "refresh", () => d.toggleResolve(i.id))
      )}
      {item("Edit ticket", "edit", () => d.setEditTarget(i))}
      {d.me && canDeleteTickets(d.me.role) && item("Delete permanently", "trash", () => d.setPermanentDeleteTarget(i), true)}
      {i.isResolved || i.isArchived
        ? item(i.isArchived ? "Restore from archive" : "Archive ticket", "archive", () => d.toggleArchive(i.id))
        : item("Archive ticket", "archive", () => { d.setDeleteTarget(i); }, true)}
      {i.isResolved && item("Remove from list", "trash", () => d.remove([i.id], `Ticket ${i.ticket} removed from list.`), true)}
    </div>
  );
}

export function TicketRow({ i, onOpen }: Props) {
  const now = useLiveNow();
  const d = useDashboard();
  const [menu, setMenu] = useState(false);
  const t = ticketTone(i, now);
  const late = i.isResolved && isLate(i, now);
  const done = i.isResolved || i.isArchived;
  const wa = toWaLink(i.contact);
  const maps = toMapsLink(i.address, i.location);
  const teamCode = (i.tim ?? "").trim();
  const teamKey = teamCode.toLowerCase();
  const teamMatch = teamCode && teamCode !== "-"
    ? (d.teams.find((tt) => tt.code.trim().toLowerCase() === teamKey && (!i.areaId || tt.areaId === i.areaId))
      ?? d.teams.find((tt) => tt.code.trim().toLowerCase() === teamKey))
    : undefined;
  const teamName = (teamMatch?.name ?? "").trim();
  const teamText = !teamCode || teamCode === "-" ? "No team" : (teamName || teamCode);

  return (
    <div className={`ticket-row t-${t}${done ? " is-done" : ""}`} onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}>
      <span className="tr-rail" aria-hidden="true" />
      <div className="tr-main">
        <div className="tr-line1">
          <span className="tr-ticket mono">{i.ticket}</span>
          <span className={`status-badge b-${t}`}>{statusLabel(i, now)}</span>
          {late && <span className="late-note">over SLA</span>}
          {i.isPaused && i.holdReason && <span className="tr-hold" title={i.holdReason}>{i.holdReason}</span>}
        </div>
        <div className="tr-title">{i.title}</div>
        <div className="tr-sub">
          <span>{i.location}</span><span className="sep">·</span>
          <span title={teamCode && teamCode !== "-" && teamName ? `${teamName} (${teamCode})` : undefined}>{teamText}</span><span className="sep">·</span>
          <span>{i.pic !== "-" ? i.pic : "No PIC"}</span><span className="sep">·</span>
          <span>{i.areaId?.toUpperCase() ?? "No area"}</span>
        </div>
        <div className="tr-sub muted">
          <span>Opened {fmtWIB(i.openedAt)}</span><span className="sep">·</span>
          <span>SLA {i.slaHours} hours</span><span className="sep">·</span>
          <span>Elapsed {elapsedLabel(i, now)}</span>
          {i.isResolved && i.resolvedAt && <><span className="sep">·</span><span>Done {fmtWIB(i.resolvedAt)}</span></>}
        </div>
      </div>
      <div className="tr-right">
        <div className={`tr-timer mono${done ? " is-done" : ""}`}>{countdown(i, now)}</div>
        <div className="tr-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="btn sm primary"
            onClick={() => d.copyFollowUp(i)}
            title="Copy WhatsApp follow-up message"
          >
            <Icon name="chat" size={14} /> <span>FU WA</span>
          </button>
          <button
            className="btn sm"
            onClick={() => (i.isResolved ? d.toggleArchive(i.id) : d.toggleResolve(i.id))}
            title={i.isResolved ? (i.isArchived ? "Restore from archive" : "Archive") : "Mark Done"}
          >
            <Icon name={i.isResolved ? "archive" : "check"} size={14} />
            <span>{i.isResolved ? (i.isArchived ? "Restore" : "Archive") : "Done"}</span>
          </button>
          <div className="menu-wrap">
            <button className="btn sm icon-only" onClick={() => setMenu((v) => !v)} aria-label="More actions" aria-expanded={menu}>
              <Icon name="more" size={16} />
            </button>
            {menu && <OverflowMenu i={i} onClose={() => setMenu(false)} />}
          </div>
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
}

export function TicketCard({ i, onOpen }: Props) {
  const now = useLiveNow();
  const d = useDashboard();
  const [menu, setMenu] = useState(false);
  const t = ticketTone(i, now);
  const done = i.isResolved || i.isArchived;
  const late = i.isResolved && isLate(i, now);
  const teamCode = (i.tim ?? "").trim();
  const teamKey = teamCode.toLowerCase();
  const teamMatch = teamCode && teamCode !== "-"
    ? (d.teams.find((tt) => tt.code.trim().toLowerCase() === teamKey && (!i.areaId || tt.areaId === i.areaId))
      ?? d.teams.find((tt) => tt.code.trim().toLowerCase() === teamKey))
    : undefined;
  const teamName = (teamMatch?.name ?? "").trim();
  const teamText = !teamCode || teamCode === "-" ? "—" : (teamName || teamCode);

  return (
    <div className={`ticket-card t-${t}${done ? " is-done" : ""}`} onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}>
      <div className="tc-head">
        <span className="tr-ticket mono">{i.ticket}</span>
        <span className={`status-badge b-${t}`}>{statusLabel(i, now)}</span>
      </div>
      <div className="tc-title">{i.title}</div>
      <div className={`tc-timer mono${done ? " is-done" : ""}`}>{countdown(i, now)}</div>
      <div className="tc-meter"><i style={{ width: `${Math.round(progress(i, now) * 100)}%` }} /></div>
      <div className="tc-meta">
        <span>Location</span><b title={i.location}>{i.location}</b>
        <span>Device</span><b title={i.device}>{i.device}</b>
        <span>Team / PIC</span><b title={teamCode && teamCode !== "-" && teamName ? `${teamName} (${teamCode})` : undefined}>{teamText} · {i.pic !== "-" ? i.pic : "—"}</b>
        <span>Area</span><b>{i.areaId?.toUpperCase() ?? "—"}</b>
        <span>Opened</span><b>{fmtWIB(i.openedAt)}</b>
      </div>
      {late && <div className="late-note block">Done over SLA — counted in KPI.</div>}
      {i.isPaused && i.holdReason && <div className="tr-hold block" title={i.holdReason}>On hold: {i.holdReason}</div>}
      <div className="tc-actions" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm primary" onClick={() => d.copyFollowUp(i)}>
          <Icon name="chat" size={14} /> <span>FU WA</span>
        </button>
        <button className="btn sm" onClick={() => (i.isResolved ? d.toggleArchive(i.id) : d.toggleResolve(i.id))}>
          <Icon name={i.isResolved ? "archive" : "check"} size={14} />
          <span>{i.isResolved ? (i.isArchived ? "Restore" : "Archive") : "Done"}</span>
        </button>
        <div className="menu-wrap">
          <button className="btn sm icon-only" onClick={() => setMenu((v) => !v)} aria-label="More actions" aria-expanded={menu}>
            <Icon name="more" size={16} />
          </button>
          {menu && <OverflowMenu i={i} onClose={() => setMenu(false)} />}
        </div>
      </div>
    </div>
  );
}
