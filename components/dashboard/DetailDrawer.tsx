"use client";

import { useEffect } from "react";
import { useLiveNow } from "./useLiveNow";
import { useDashboard } from "./DashboardContext";
import { Icon } from "./ui";
import {
  badge, countdown, elapsedLabel, fmtWIB, formatDurationShort, isLate,
  signedRemaining, toMapsLink, toWaLink, totalPausedSec,
} from "@/lib/sla";
import { ticketTone } from "./TicketViews2";

const SOURCE: Record<string, string> = {
  "Open Date/Time": "Tanggal/jam buka",
  "Log Awal": "Catatan awal",
  "ID Tiket": "ID tiket",
  "Waktu Paste": "Waktu input",
  "TT Release": "TT release",
  Manual: "Manual",
};

export function DetailDrawer() {
  const d = useDashboard();
  const now = useLiveNow();
  const i = d.items.find((x) => x.id === d.detailId) ?? null;

  useEffect(() => {
    if (!i) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); d.setDetailId(null); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [i, d]);

  if (!i) return null;
  const t = ticketTone(i, now);
  const done = i.isResolved || i.isArchived;
  const rem = signedRemaining(i, now);
  const deadline = i.openedAt + i.slaHours * 3600_000 + totalPausedSec(i, now) * 1000;
  const wa = toWaLink(i.contact);
  const maps = toMapsLink(i.address, i.location);

  const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section className="dd-section">
      <h4>{title}</h4>
      {children}
    </section>
  );

  return (
    <div className="overlay" onMouseDown={() => d.setDetailId(null)}>
      <aside className="drawer" onMouseDown={(e) => e.stopPropagation()} aria-label={`Detail tiket ${i.ticket}`}>
        <header className="drawer-head">
          <div className="drawer-head-main">
            <span className="mono dim">{i.ticket}</span>
            <span className={`status-badge b-${t}`}>{badge(i, now)}</span>
            {i.isResolved && isLate(i, now) && <span className="late-note">lewat SLA</span>}
          </div>
          <div className="drawer-head-title">{i.title}</div>
          <button className="icon-btn" onClick={() => d.setDetailId(null)} aria-label="Tutup detail">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="drawer-body">
          <div className={`dd-timer mono${done ? " is-done" : ""}`}>
            {countdown(i, now)}
            <span>{done ? "Waktu berhenti saat selesai/arsip" : rem > 0 ? `Batas ${fmtWIB(deadline)}` : "SLA terlewat"}</span>
          </div>

          <Section title="Identifikasi">
            <dl className="dd-grid">
              <div><dt>Area</dt><dd>{i.areaId?.toUpperCase() ?? "—"}</dd></div>
              <div><dt>Jenis</dt><dd>{i.kind}</dd></div>
              <div><dt>Tim</dt><dd>{i.tim !== "-" ? i.tim : "—"}</dd></div>
              <div><dt>PIC</dt><dd>{i.pic !== "-" ? i.pic : "—"}</dd></div>
              <div><dt>Lokasi</dt><dd>{i.location}</dd></div>
              <div><dt>Dampak</dt><dd>{i.impact} pengguna</dd></div>
              <div><dt>Perangkat</dt><dd>{i.device}</dd></div>
              <div><dt>Port / PON</dt><dd>{i.portPon || "—"}</dd></div>
              <div><dt>CRT</dt><dd>{i.crt || "—"}</dd></div>
              <div><dt>Kontak</dt><dd>
                {i.contact || "—"}
                {wa && <a className="ext-link" href={wa} target="_blank" rel="noreferrer">Chat WA ↗</a>}
              </dd></div>
            </dl>
            {i.address && (
              <p className="dd-address">
                {i.address}{" "}
                {maps && <a className="ext-link" href={maps} target="_blank" rel="noreferrer">Maps ↗</a>}
              </p>
            )}
          </Section>

          <Section title="Waktu & SLA">
            <dl className="dd-grid">
              <div><dt>Dibuka</dt><dd>{fmtWIB(i.openedAt)}</dd></div>
              <div><dt>Sumber waktu</dt><dd>{SOURCE[i.openTimeSource] ?? i.openTimeSource}</dd></div>
              <div><dt>Target SLA</dt><dd>{i.slaHours} jam</dd></div>
              <div><dt>Berjalan</dt><dd>{elapsedLabel(i, now)}</dd></div>
              <div><dt>Total hold</dt><dd>{formatDurationShort(Math.round(totalPausedSec(i, now)))}</dd></div>
              <div><dt>Selesai</dt><dd>{i.resolvedAt ? fmtWIB(i.resolvedAt) : "—"}</dd></div>
            </dl>
          </Section>

          {i.notes && <Section title="Catatan PIC"><p className="dd-note">{i.notes}</p></Section>}
          {i.complaints.length > 0 && <Section title="Keluhan"><ul className="dd-list">{i.complaints.map((x, k) => <li key={k}>{x}</li>)}</ul></Section>}
          {i.actionItems.length > 0 && <Section title="Tindak lanjut"><ul className="dd-list">{i.actionItems.map((x, k) => <li key={k}>{x}</li>)}</ul></Section>}
          {i.holdHistory && i.holdHistory.length > 0 && (
            <Section title="Riwayat penahanan">
              <ul className="dd-list">{i.holdHistory.map((h, k) => (
                <li key={k}>{fmtWIB(h.startedAt)} – {h.endedAt ? fmtWIB(h.endedAt) : "berjalan"}: {h.reason}</li>
              ))}</ul>
            </Section>
          )}
          {i.activity && i.activity.length > 0 && (
            <Section title="Riwayat perubahan">
              <ul className="dd-list">{[...i.activity].reverse().map((a) => (
                <li key={a.id}>{fmtWIB(a.at)} · <b>{a.actorName}</b> · {a.summary}</li>
              ))}</ul>
            </Section>
          )}
          <p className="dd-audit">
            Diinput {i.createdByName ?? "—"}
            {i.updatedByName && <> · Diubah terakhir {i.updatedByName}</>}
            {" · "}Versi {i.version ?? 0}
          </p>
        </div>

        <footer className="drawer-foot">
          <button className="btn sm" onClick={() => d.copyFollowUp(i)}><Icon name="chat" size={15} /> FU WA</button>
          <button className="btn sm" onClick={() => { d.setDetailId(null); d.setEditTarget(i); }}><Icon name="edit" size={15} /> Ubah</button>
          <button
            className="btn sm primary"
            onClick={() => (i.isResolved ? d.toggleArchive(i.id) : d.toggleResolve(i.id))}
          >
            <Icon name={i.isResolved ? "archive" : "check"} size={15} />
            {i.isResolved ? (i.isArchived ? "Pulihkan" : "Arsipkan") : "Selesai"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
