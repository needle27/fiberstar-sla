"use client";

import { useLiveNow } from "./useLiveNow";
import { useDashboard, useOverlay } from "./DashboardContext";
import { ModalPresence, useDialog } from "./useDialog";
import { canDeleteTickets } from "@/lib/permissions";
import type { Incident } from "@/lib/types";
import { Icon } from "./ui";
import { formatTeamDisplay } from "@/lib/teams";
import {
  badge, countdown, elapsedLabel, fmtWIB, formatDurationShort, isLate,
  openTimeSourceLabel, signedRemaining, toMapsLink, toWaLink, totalPausedSec,
} from "@/lib/sla";
import { ticketTone } from "./TicketViews2";
import { RfoPanel } from "./RfoPanel";

export function DetailDrawer() {
  const d = useDashboard();
  const o = useOverlay();
  const active = o.detailId ? d.items.find((x) => x.id === o.detailId) ?? null : null;
  return (
    <ModalPresence value={active}>
      {(incident) => <DetailDrawerBody incident={incident} />}
    </ModalPresence>
  );
}

function DetailDrawerBody({ incident: i }: { incident: Incident }) {
  const d = useDashboard();
  const o = useOverlay();
  const live = Boolean(!i.isResolved && !i.isArchived && !i.isPaused);
  const now = useLiveNow(live);
  const teamDisplay = (code: string) => formatTeamDisplay(code, d.teamMap);

  const { titleId, dialogProps } = useDialog(() => o.setDetailId(null));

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
    <dialog {...dialogProps} className="modal-dialog is-drawer">
      <header className="drawer-head">
        <div className="drawer-head-main">
          <span className="mono dim">{i.ticket}</span>
          <span className={`status-badge b-${t}`}>{badge(i, now)}</span>
          {i.isResolved && isLate(i, now) && <span className="late-note">OVER SLA</span>}
        </div>
        <div className="drawer-head-title" id={titleId}>{i.title}</div>
        <button type="button" className="icon-btn" onClick={() => o.setDetailId(null)} aria-label="Tutup detail">
          <Icon name="close" size={18} />
        </button>
      </header>

      <div className="drawer-body">
        <div className={`dd-timer mono${done ? " is-done" : ""}`}>
          {countdown(i, now)}
          <span>{done ? "Countdown berhenti saat Done/Archived" : rem > 0 ? `Deadline ${fmtWIB(deadline)}` : "Over SLA"}</span>
        </div>

        <Section title="Identitas">
          <dl className="dd-grid">
            <div><dt>Area</dt><dd>{i.areaId?.toUpperCase() ?? "—"}</dd></div>
            <div><dt>Jenis</dt><dd>{i.kind}</dd></div>
            <div><dt>Tim</dt><dd>{teamDisplay(i.tim)}</dd></div>
            <div><dt>PIC</dt><dd>{i.pic !== "-" ? i.pic : "—"}</dd></div>
            <div><dt>Lokasi</dt><dd>{i.location}</dd></div>
            <div><dt>Dampak</dt><dd>{i.impact} user</dd></div>
            <div><dt>Device</dt><dd>{i.device}</dd></div>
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
            <div><dt>Sumber waktu</dt><dd>{openTimeSourceLabel(i.openTimeSource)}</dd></div>
            <div><dt>Target SLA</dt><dd>{i.slaHours} jam</dd></div>
            <div><dt>Berjalan</dt><dd>{elapsedLabel(i, now)}</dd></div>
            <div><dt>Total hold</dt><dd>{formatDurationShort(Math.round(totalPausedSec(i, now)))}</dd></div>
            <div><dt>Done</dt><dd>{i.resolvedAt ? fmtWIB(i.resolvedAt) : "—"}</dd></div>
          </dl>
        </Section>

        {(i.isResolved || i.restoredAt != null) && <RfoPanel incident={i} />}
        {i.notes && <Section title={/(^|\n)RFO:/.test(i.notes) ? "RFO & laporan" : "Catatan PIC"}><p className="dd-note">{i.notes}</p></Section>}
        {i.complaints.length > 0 && <Section title="Keluhan"><ul className="dd-list">{i.complaints.map((x, k) => <li key={k}>{x}</li>)}</ul></Section>}
        {i.actionItems.length > 0 && <Section title="Follow-up"><ul className="dd-list">{i.actionItems.map((x, k) => <li key={k}>{x}</li>)}</ul></Section>}
        {i.holdHistory && i.holdHistory.length > 0 && (
          <Section title="Riwayat hold">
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
          Dibuat oleh {i.createdByName ?? "—"}
          {i.updatedByName && <> · Terakhir diubah oleh {i.updatedByName}</>}
          {" · "}Versi {i.version ?? 0}
        </p>
      </div>

      <footer className="drawer-foot">
        <button type="button" className="btn sm" onClick={() => d.copyFollowUp(i)}><Icon name="chat" size={15} /> FU WA</button>
        {d.canTicket && (
          <button type="button" className="btn sm" onClick={() => { o.setDetailId(null); o.setEditTarget(i); }}><Icon name="edit" size={15} /> Edit</button>
        )}
        {d.canTicket && d.me && canDeleteTickets(d.me.role) && (
          <button type="button" className="btn sm danger" onClick={() => { o.setDetailId(null); o.setPermanentDeleteTarget(i); }}>
            <Icon name="trash" size={15} /> Hapus
          </button>
        )}
        {d.canTicket && (
          <button
            type="button"
            className="btn sm primary"
            onClick={() => (i.isResolved ? d.toggleArchive(i.id) : o.setDoneTarget(i))}
          >
            <Icon name={i.isResolved ? "archive" : "check"} size={15} />
            {i.isResolved ? (i.isArchived ? "Pulihkan" : "Arsipkan") : "Done"}
          </button>
        )}
      </footer>
    </dialog>
  );
}
