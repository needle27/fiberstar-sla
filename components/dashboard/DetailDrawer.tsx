"use client";

import { useEffect } from "react";
import { useLiveNow } from "./useLiveNow";
import { useDashboard } from "./DashboardContext";
import { canDeleteTickets } from "@/lib/permissions";
import { Icon } from "./ui";
import { teamLabel } from "@/lib/teams";
import {
  badge, countdown, elapsedLabel, fmtWIB, formatDurationShort, isLate,
  openTimeSourceLabel, signedRemaining, toMapsLink, toWaLink, totalPausedSec,
} from "@/lib/sla";
import { ticketTone } from "./TicketViews2";

export function DetailDrawer() {
  const d = useDashboard();
  const now = useLiveNow();
  const i = d.items.find((x) => x.id === d.detailId) ?? null;
  const teamDisplay = (code: string) => {
    const c = (code ?? "").trim();
    if (!c || c === "-") return "—";
    const key = c.toLowerCase();
    const match = d.teams.find((t) => t.code.trim().toLowerCase() === key && (!i?.areaId || t.areaId === i.areaId))
      ?? d.teams.find((t) => t.code.trim().toLowerCase() === key);
    if (!match) return c;
    const name = teamLabel(match).trim();
    return name && name.toLowerCase() !== key ? `${name} (${c})` : c;
  };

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
      <aside className="drawer" onMouseDown={(e) => e.stopPropagation()} aria-label={`Ticket detail ${i.ticket}`}>
        <header className="drawer-head">
          <div className="drawer-head-main">
            <span className="mono dim">{i.ticket}</span>
            <span className={`status-badge b-${t}`}>{badge(i, now)}</span>
            {i.isResolved && isLate(i, now) && <span className="late-note">over SLA</span>}
          </div>
          <div className="drawer-head-title">{i.title}</div>
          <button className="icon-btn" onClick={() => d.setDetailId(null)} aria-label="Close detail">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="drawer-body">
          <div className={`dd-timer mono${done ? " is-done" : ""}`}>
            {countdown(i, now)}
            <span>{done ? "Countdown stopped when Done/Archived" : rem > 0 ? `Deadline ${fmtWIB(deadline)}` : "Over SLA"}</span>
          </div>

          <Section title="Identification">
            <dl className="dd-grid">
              <div><dt>Area</dt><dd>{i.areaId?.toUpperCase() ?? "—"}</dd></div>
              <div><dt>Type</dt><dd>{i.kind}</dd></div>
              <div><dt>Team</dt><dd>{teamDisplay(i.tim)}</dd></div>
              <div><dt>PIC</dt><dd>{i.pic !== "-" ? i.pic : "—"}</dd></div>
              <div><dt>Location</dt><dd>{i.location}</dd></div>
              <div><dt>Impact</dt><dd>{i.impact} users</dd></div>
              <div><dt>Device</dt><dd>{i.device}</dd></div>
              <div><dt>Port / PON</dt><dd>{i.portPon || "—"}</dd></div>
              <div><dt>CRT</dt><dd>{i.crt || "—"}</dd></div>
              <div><dt>Contact</dt><dd>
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

          <Section title="Time & SLA">
            <dl className="dd-grid">
              <div><dt>Opened</dt><dd>{fmtWIB(i.openedAt)}</dd></div>
              <div><dt>Time source</dt><dd>{openTimeSourceLabel(i.openTimeSource)}</dd></div>
              <div><dt>SLA target</dt><dd>{i.slaHours} hours</dd></div>
              <div><dt>Elapsed</dt><dd>{elapsedLabel(i, now)}</dd></div>
              <div><dt>Total hold</dt><dd>{formatDurationShort(Math.round(totalPausedSec(i, now)))}</dd></div>
              <div><dt>Done</dt><dd>{i.resolvedAt ? fmtWIB(i.resolvedAt) : "—"}</dd></div>
            </dl>
          </Section>

          {i.notes && <Section title="PIC notes"><p className="dd-note">{i.notes}</p></Section>}
          {i.complaints.length > 0 && <Section title="Complaints"><ul className="dd-list">{i.complaints.map((x, k) => <li key={k}>{x}</li>)}</ul></Section>}
          {i.actionItems.length > 0 && <Section title="Follow-up"><ul className="dd-list">{i.actionItems.map((x, k) => <li key={k}>{x}</li>)}</ul></Section>}
          {i.holdHistory && i.holdHistory.length > 0 && (
            <Section title="Hold history">
              <ul className="dd-list">{i.holdHistory.map((h, k) => (
                <li key={k}>{fmtWIB(h.startedAt)} – {h.endedAt ? fmtWIB(h.endedAt) : "running"}: {h.reason}</li>
              ))}</ul>
            </Section>
          )}
          {i.activity && i.activity.length > 0 && (
            <Section title="Change history">
              <ul className="dd-list">{[...i.activity].reverse().map((a) => (
                <li key={a.id}>{fmtWIB(a.at)} · <b>{a.actorName}</b> · {a.summary}</li>
              ))}</ul>
            </Section>
          )}
          <p className="dd-audit">
            Created by {i.createdByName ?? "—"}
            {i.updatedByName && <> · Last updated by {i.updatedByName}</>}
            {" · "}Version {i.version ?? 0}
          </p>
        </div>

        <footer className="drawer-foot">
          <button className="btn sm" onClick={() => d.copyFollowUp(i)}><Icon name="chat" size={15} /> FU WA</button>
          <button className="btn sm" onClick={() => { d.setDetailId(null); d.setEditTarget(i); }}><Icon name="edit" size={15} /> Edit</button>
          {d.me && canDeleteTickets(d.me.role) && (
            <button className="btn sm danger" onClick={() => { d.setDetailId(null); d.setPermanentDeleteTarget(i); }}>
              <Icon name="trash" size={15} /> Delete
            </button>
          )}
          <button
            className="btn sm primary"
            onClick={() => (i.isResolved ? d.toggleArchive(i.id) : d.toggleResolve(i.id))}
          >
            <Icon name={i.isResolved ? "archive" : "check"} size={15} />
            {i.isResolved ? (i.isArchived ? "Restore" : "Archive") : "Done"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
