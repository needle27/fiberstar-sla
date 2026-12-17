"use client";

import { FILTER_SPECS } from "@/lib/filters";
import { KPI_PERIODS, SLA_TARGET, formatDurationShort } from "@/lib/sla";
import type { Filter, Sort } from "@/lib/types";
import { useDashboard } from "../DashboardContext";
import { TicketCard, TicketRow } from "../TicketViews2";
import { EmptyState, Icon, Skeleton } from "../ui";

export function TicketsPage() {
  const d = useDashboard();

  const telemetry = [
    { label: "SLA", value: d.kAll.pct == null ? "–" : `${d.kAll.pct.toFixed(d.kAll.pct === 100 ? 0 : 1)}%`, tone: d.kAll.pct == null ? "na" : d.kAll.pct >= SLA_TARGET ? "good" : "warn" },
    { label: "Total", value: String(d.kAll.total), tone: "na" },
    { label: "Active", value: String(d.c.active), tone: "na" },
    { label: "≤1 Hour", value: String(d.c.critical), tone: d.c.critical ? "warn" : "na" },
    { label: "Over SLA", value: String(d.c.overdue), tone: d.c.overdue ? "bad" : "na" },
    { label: "Done Over SLA", value: String(d.c.late), tone: "na" },
    { label: "Hold", value: String(d.c.paused), tone: d.c.paused ? "warn" : "na" },
    { label: "Done", value: String(d.c.resolved), tone: "na" },
    { label: "MTTR", value: formatDurationShort(d.kAll.mttrSeconds), tone: "na" },
  ];

  return (
    <div className="page tickets-page">
      <section className="telemetry" aria-label="SLA telemetry">
        <div className="tele-scroll">
          {telemetry.map((t) => (
            <div className={`tele-item t-${t.tone}`} key={t.label}>
              <span className="tele-label">{t.label}</span>
              <span className="tele-value mono">{t.value}</span>
            </div>
          ))}
        </div>
        <div className="tele-tools">
          <select
            className="compact-select"
            aria-label="KPI period"
            value={d.period}
            onChange={(e) => d.setPeriod(e.target.value as typeof d.period)}
          >
            {KPI_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <button className="icon-btn" onClick={() => void d.copyKpiWA()} title="Copy KPI recap via WhatsApp" aria-label="Copy KPI recap">
            <Icon name="chat" size={17} />
          </button>
          <button className="icon-btn" onClick={d.exportCsv} title="Export CSV" aria-label="Export CSV">
            <Icon name="download" size={17} />
          </button>
        </div>
      </section>

      <div className="filter-bar" role="tablist" aria-label="Ticket status filter">
        {FILTER_SPECS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={d.filter === f.key}
            className={`filter-chip bd-${f.tone}${d.filter === f.key ? " on" : ""}`}
            onClick={() => d.setFilter(f.key as Filter)}
          >
            {f.label}<span className="chip-count mono">{d.c[f.key]}</span>
          </button>
        ))}
      </div>

      <div className="tools">
        <label className="search-box">
          <Icon name="search" size={16} />
          <input
            data-global-search
            type="search"
            name="ticket-search"
            autoComplete="off"
            placeholder="Search ticket, location, device, PIC, team…"
            value={d.query}
            onChange={(e) => d.setQuery(e.target.value)}
          />
        </label>
        <select className="compact-select" value={d.sort} onChange={(e) => d.setSort(e.target.value as Sort)} aria-label="Sort tickets">
          <option value="urgent">Most urgent</option>
          <option value="newest">Newest</option>
          <option value="ticket">Ticket number</option>
        </select>
        <div className="seg" role="tablist" aria-label="View mode">
          <button className={`seg-btn${d.viewMode === "compact" ? " on" : ""}`} onClick={() => d.switchView("compact")} title="Compact list">
            <Icon name="list" size={15} /> <span>List</span>
          </button>
          <button className={`seg-btn${d.viewMode === "card" ? " on" : ""}`} onClick={() => d.switchView("card")} title="Compact cards">
            <Icon name="grid" size={15} /> <span>Card</span>
          </button>
        </div>
        {d.resolvedActiveIds.length > 0 && (
          <button
            className="btn sm"
            onClick={() => d.mutateMany(
              d.resolvedActiveIds,
              (i, ts) => ({ ...i, isArchived: true, archivedAt: ts }),
              `${d.resolvedActiveIds.length} done tickets archived (still counted in KPI).`,
            )}
          >
            Archive done ({d.resolvedActiveIds.length})
          </button>
        )}
      </div>

      {!d.loaded ? (
        <Skeleton rows={5} />
      ) : d.list.length === 0 ? (
        <EmptyState
          title={d.items.length ? "No matching tickets" : "No tickets yet"}
          hint={d.items.length ? "Change the filter or search query." : "Paste a WhatsApp notification or load a sample to start."}
          action={!d.items.length && d.canTicket
            ? <button className="btn primary sm" onClick={d.loadSample}>Load sample tickets</button>
            : undefined}
        />
      ) : d.viewMode === "compact" ? (
        <div className="ticket-list">
          {d.list.map((i) => <TicketRow key={i.id} i={i} onOpen={() => d.setDetailId(i.id)} />)}
        </div>
      ) : (
        <div className="ticket-cards">
          {d.list.map((i) => <TicketCard key={i.id} i={i} onOpen={() => d.setDetailId(i.id)} />)}
        </div>
      )}

      {!d.canTicket && (
        <p className="mode-note">
          View-only mode: this account can only view data within its area and access scope.
        </p>
      )}
    </div>
  );
}
