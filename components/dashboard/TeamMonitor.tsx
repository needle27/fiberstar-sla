"use client";

import { useMemo, useState } from "react";
import { badge, countdown, fmtWIB, isOverdue } from "@/lib/sla";
import { buildTeamMonitoring, buildTeamMonitoringWA, type MonitoredTicket, type TeamMonitorGroup } from "@/lib/teamMonitoring";
import { copyText, useDashboard, useOverlayActions } from "./DashboardContext";
import { useLiveNow } from "./useLiveNow";
import { EmptyState, Icon, Skeleton } from "./ui";

type Mode = "all" | "progress" | "idle";

function ago(at: number, now: number) {
  const mins = Math.max(0, Math.round((now - at) / 60_000));
  if (mins < 1) return "baru saja";
  if (mins < 60) return `${mins} mnt lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}j lalu`;
  return `${Math.floor(hours / 24)}h lalu`;
}

function ticketTone(i: MonitoredTicket["incident"], now: number) {
  if (i.isPaused || i.restoredAt != null) return "hold";
  if (isOverdue(i, now)) return "over";
  return "ok";
}

function MonitorTicketRow({ ticket, now }: { ticket: MonitoredTicket; now: number }) {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const i = ticket.incident;
  const tone = ticketTone(i, now);
  const link = i.title && i.title !== "-" ? i.title : i.location !== "-" ? i.location : i.device !== "-" ? i.device : "Link belum tercatat";
  const technical = [i.device, i.portPon].filter((value) => value && value !== "-").join(" · ");
  const update = ticket.update;

  return (
    <li className={`mon-ticket t-${tone}`}>
      <span className="tr-rail" aria-hidden="true" />
      <button type="button" className="mon-ticket-main" onClick={() => overlay.setDetailId(i.id)} aria-label={`Buka detail tiket ${i.ticket}`}>
        <span className="mon-ticket-top">
          <b className="mono">{i.ticket}</b>
          <span className={`status-badge b-${tone}`}>{badge(i, now)}</span>
        </span>
        <span className="mon-link">{link}</span>
        {technical && <span className="mon-tech">{technical}{i.pic !== "-" ? ` · PIC ${i.pic}` : ""}</span>}
        <span className="mon-update">
          {update
            ? <><b>{update.at ? fmtWIB(update.at) : "Update"}</b> {update.text}</>
            : "Belum ada update progres"}
        </span>
      </button>
      <div className="mon-ticket-side">
        <span className={`mon-timer mono${tone === "over" ? " is-over" : ""}`}>{countdown(i, now)}</span>
        {update?.at != null && <small className="mon-ago">{ago(update.at, now)}</small>}
        <button
          type="button"
          className="btn sm primary"
          onClick={() => void d.copyFollowUp(i)}
          title="Salin pesan follow-up WhatsApp"
        >
          <Icon name="chat" size={14} /> <span>FU WA</span>
        </button>
      </div>
    </li>
  );
}

function TeamMonitorCard({ group, now }: { group: TeamMonitorGroup; now: number }) {
  const isProgress = group.status === "progress";
  return (
    <article className={`mon-team is-${group.status}`}>
      <header className="mon-team-head">
        <div className="mon-team-id">
          <h3>{group.label}</h3>
          {(group.label !== group.code || group.members) && (
            <p>
              {group.label !== group.code && <span className="mono">{group.code}</span>}
              {group.label !== group.code && group.members && " · "}
              {group.members}
            </p>
          )}
        </div>
        <span className={`mon-status is-${group.status}`}>
          {isProgress ? `Progress · ${group.tickets.length} TT` : "Idle"}
        </span>
      </header>

      {group.tickets.length > 0 && (
        <ul className="mon-ticket-list">
          {group.tickets.map((ticket) => (
            <MonitorTicketRow key={ticket.incident.id} ticket={ticket} now={now} />
          ))}
        </ul>
      )}

      {group.held.length > 0 && (
        <div className="mon-held">
          <div className="mon-held-head">
            <b>Tertahan</b>
            <span>{group.held.length} TT</span>
          </div>
          <ul className="mon-ticket-list">
            {group.held.map((ticket) => (
              <MonitorTicketRow key={ticket.incident.id} ticket={ticket} now={now} />
            ))}
          </ul>
        </div>
      )}

      {!isProgress && group.held.length === 0 && (
        <p className="mon-idle-note">Tidak ada TT berjalan.</p>
      )}
    </article>
  );
}

export function TeamMonitor() {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const now = useLiveNow();
  const [mode, setMode] = useState<Mode>("all");
  const [query, setQuery] = useState("");

  const monitoring = useMemo(() => buildTeamMonitoring(d.items, d.teams), [d.items, d.teams]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return monitoring.groups.filter((group) => {
      if (mode !== "all" && group.status !== mode) return false;
      if (!q) return true;
      const ticketText = [...group.tickets, ...group.held]
        .map(({ incident }) => [incident.ticket, incident.title, incident.location, incident.device, incident.portPon, incident.pic].join(" "))
        .join(" ");
      return [group.code, group.label, group.members, ticketText].join(" ").toLowerCase().includes(q);
    });
  }, [mode, monitoring.groups, query]);

  async function copyMonitoringWA() {
    const visible = {
      groups: filtered,
      total: filtered.length,
      progress: filtered.filter((group) => group.status === "progress").length,
      idle: filtered.filter((group) => group.status === "idle").length,
    };
    const ok = await copyText(buildTeamMonitoringWA(visible, now));
    overlay.say(ok ? "FU WA monitoring tim disalin." : "Gagal menyalin FU WA monitoring.", !ok);
  }

  if (!d.loaded) {
    return (
      <div className="monitor-page">
        <Skeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="monitor-page">
      <div className="section-toolbar">
        <div>
          <h2>Monitoring tim</h2>
          <p>Pantau tim yang sedang mengerjakan TT dan tim yang idle secara langsung.</p>
        </div>
        <div className="toolbar-actions">
          <button
            type="button"
            className="btn sm primary"
            onClick={() => void copyMonitoringWA()}
            disabled={!filtered.length}
            title="Salin ringkasan monitoring tim untuk WhatsApp"
          >
            <Icon name="chat" size={14} /> FU WA
          </button>
        </div>
      </div>

      <div className="mon-summary" aria-label="Ringkasan monitoring tim">
        <div className="mon-stat">
          <span>Tim aktif</span>
          <b>{monitoring.total}</b>
        </div>
        <div className="mon-stat is-progress">
          <span>Progress</span>
          <b>{monitoring.progress}</b>
        </div>
        <div className="mon-stat is-idle">
          <span>Idle</span>
          <b>{monitoring.idle}</b>
        </div>
      </div>

      <div className="mon-controls">
        <div className="seg" role="group" aria-label="Filter status tim">
          {([
            ["all", "Semua"],
            ["progress", `Progress (${monitoring.progress})`],
            ["idle", `Idle (${monitoring.idle})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`seg-btn${mode === key ? " on" : ""}`}
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="search-box compact">
          <Icon name="search" size={15} />
          <input
            type="search"
            name="team-monitor-search"
            autoComplete="off"
            placeholder="Cari tim, TT, atau link…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Tidak ada tim yang cocok"
          hint={monitoring.total ? "Ubah filter atau kata kunci pencarian." : "Belum ada tim aktif atau tiket berjalan."}
        />
      ) : (
        <div className="mon-list">
          {filtered.map((group) => <TeamMonitorCard key={group.code.toLowerCase()} group={group} now={now} />)}
        </div>
      )}
    </div>
  );
}
