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

/** Status untuk WARN warna: merah HANYA untuk tiket aktif yang breach. */
export function ticketTone(i: Incident, now: number): "done" | "hold" | "over" | "warn" | "ok" {
  if (i.isArchived || i.isResolved) return "done";
  if (i.isPaused) return "hold";
  if (isOverdue(i, now)) return "over";
  if (isCritical(i, now) || isWarning(i, now)) return "warn";
  return "ok";
}

function statusLabel(i: Incident, now: number) {
  if (i.isArchived) return "ARSIP";
  if (i.isResolved) return isLate(i, now) ? "DONE · Lewat SLA" : "DONE";
  if (i.isPaused) return isOverdue(i, now) ? "HOLD · Lewat SLA" : "HOLD";
  if (isOverdue(i, now)) return "OVER SLA";
  if (isCritical(i, now)) return "≤1 JAM";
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
        item(i.isPaused ? "Lanjutkan SLA" : "Tahan tiket", i.isPaused ? "play" : "pause", () =>
          i.isPaused ? d.resumeHold(i.id) : d.setHoldTarget(i)
        )
      ) : (
        item("Buka kembali", "refresh", () => d.toggleResolve(i.id))
      )}
      {item("Ubah data tiket", "edit", () => d.setEditTarget(i))}
      {i.isResolved || i.isArchived
        ? item(i.isArchived ? "Pulihkan dari arsip" : "Arsipkan", "archive", () => d.toggleArchive(i.id))
        : item("Arsipkan tiket", "archive", () => { d.setDeleteTarget(i); }, true)}
      {i.isResolved && item("Hapus dari daftar", "trash", () => d.remove([i.id], `Tiket ${i.ticket} dihapus dari daftar.`), true)}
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

  return (
    <div className={`ticket-row t-${t}${done ? " is-done" : ""}`} onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}>
      <span className="tr-rail" aria-hidden="true" />
      <div className="tr-main">
        <div className="tr-line1">
          <span className="tr-ticket mono">{i.ticket}</span>
          <span className={`status-badge b-${t}`}>{statusLabel(i, now)}</span>
          {late && <span className="late-note">lewat SLA</span>}
          {i.isPaused && i.holdReason && <span className="tr-hold" title={i.holdReason}>{i.holdReason}</span>}
        </div>
        <div className="tr-title">{i.title}</div>
        <div className="tr-sub">
          <span>{i.location}</span><span className="sep">·</span>
          <span>{i.tim !== "-" ? i.tim : "Tanpa tim"}</span><span className="sep">·</span>
          <span>{i.pic !== "-" ? i.pic : "Tanpa PIC"}</span><span className="sep">·</span>
          <span>{i.areaId?.toUpperCase() ?? "Tanpa area"}</span>
        </div>
        <div className="tr-sub muted">
          <span>Dibuka {fmtWIB(i.openedAt)}</span><span className="sep">·</span>
          <span>SLA {i.slaHours} jam</span><span className="sep">·</span>
          <span>Berjalan {elapsedLabel(i, now)}</span>
          {i.isResolved && i.resolvedAt && <><span className="sep">·</span><span>Selesai {fmtWIB(i.resolvedAt)}</span></>}
        </div>
      </div>
      <div className="tr-right">
        <div className={`tr-timer mono${done ? " is-done" : ""}`}>{countdown(i, now)}</div>
        <div className="tr-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="btn sm primary"
            onClick={() => d.copyFollowUp(i)}
            title="Salin pesan tindak lanjut WhatsApp"
          >
            <Icon name="chat" size={14} /> <span>FU WA</span>
          </button>
          <button
            className="btn sm"
            onClick={() => (i.isResolved ? d.toggleArchive(i.id) : d.toggleResolve(i.id))}
            title={i.isResolved ? (i.isArchived ? "Pulihkan dari arsip" : "Arsipkan") : "Tandai selesai"}
          >
            <Icon name={i.isResolved ? "archive" : "check"} size={14} />
            <span>{i.isResolved ? (i.isArchived ? "Pulihkan" : "Arsipkan") : "Selesai"}</span>
          </button>
          <div className="menu-wrap">
            <button className="btn sm icon-only" onClick={() => setMenu((v) => !v)} aria-label="Aksi lain" aria-expanded={menu}>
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
        <span>Lokasi</span><b title={i.location}>{i.location}</b>
        <span>Perangkat</span><b title={i.device}>{i.device}</b>
        <span>Tim / PIC</span><b>{i.tim !== "-" ? i.tim : "—"} · {i.pic !== "-" ? i.pic : "—"}</b>
        <span>Area</span><b>{i.areaId?.toUpperCase() ?? "—"}</b>
        <span>Dibuka</span><b>{fmtWIB(i.openedAt)}</b>
      </div>
      {late && <div className="late-note block">Selesai lewat SLA — tercatat dalam KPI.</div>}
      {i.isPaused && i.holdReason && <div className="tr-hold block" title={i.holdReason}>Ditahan: {i.holdReason}</div>}
      <div className="tc-actions" onClick={(e) => e.stopPropagation()}>
        <button className="btn sm primary" onClick={() => d.copyFollowUp(i)}>
          <Icon name="chat" size={14} /> <span>FU WA</span>
        </button>
        <button className="btn sm" onClick={() => (i.isResolved ? d.toggleArchive(i.id) : d.toggleResolve(i.id))}>
          <Icon name={i.isResolved ? "archive" : "check"} size={14} />
          <span>{i.isResolved ? (i.isArchived ? "Pulihkan" : "Arsipkan") : "Selesai"}</span>
        </button>
        <div className="menu-wrap">
          <button className="btn sm icon-only" onClick={() => setMenu((v) => !v)} aria-label="Aksi lain" aria-expanded={menu}>
            <Icon name="more" size={16} />
          </button>
          {menu && <OverflowMenu i={i} onClose={() => setMenu(false)} />}
        </div>
      </div>
    </div>
  );
}
