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
    { label: "Aktif", value: String(d.c.active), tone: "na" },
    { label: "≤1 jam", value: String(d.c.critical), tone: d.c.critical ? "warn" : "na" },
    { label: "Over SLA", value: String(d.c.overdue), tone: d.c.overdue ? "bad" : "na" },
    { label: "Terlewat", value: String(d.c.late), tone: "na" },
    { label: "Ditahan", value: String(d.c.paused), tone: d.c.paused ? "warn" : "na" },
    { label: "Selesai", value: String(d.c.resolved), tone: "na" },
    { label: "MTTR", value: formatDurationShort(d.kAll.mttrSeconds), tone: "na" },
  ];

  return (
    <div className="page tickets-page">
      <section className="telemetry" aria-label="Telemetri SLA">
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
            aria-label="Periode KPI"
            value={d.period}
            onChange={(e) => d.setPeriod(e.target.value as typeof d.period)}
          >
            {KPI_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <button className="icon-btn" onClick={() => void d.copyKpiWA()} title="Salin rekap KPI via WhatsApp" aria-label="Salin rekap KPI">
            <Icon name="chat" size={17} />
          </button>
          <button className="icon-btn" onClick={d.exportCsv} title="Ekspor CSV" aria-label="Ekspor CSV">
            <Icon name="download" size={17} />
          </button>
        </div>
      </section>

      <div className="filter-bar" role="tablist" aria-label="Filter status tiket">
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
            placeholder="Cari tiket, lokasi, perangkat, PIC, tim…"
            value={d.query}
            onChange={(e) => d.setQuery(e.target.value)}
          />
        </label>
        <select className="compact-select" value={d.sort} onChange={(e) => d.setSort(e.target.value as Sort)} aria-label="Urutkan tiket">
          <option value="urgent">Paling mendesak</option>
          <option value="newest">Terbaru</option>
          <option value="ticket">Nomor tiket</option>
        </select>
        <div className="seg" role="tablist" aria-label="Mode tampilan">
          <button className={`seg-btn${d.viewMode === "compact" ? " on" : ""}`} onClick={() => d.switchView("compact")} title="Daftar padat">
            <Icon name="list" size={15} /> <span>List</span>
          </button>
          <button className={`seg-btn${d.viewMode === "card" ? " on" : ""}`} onClick={() => d.switchView("card")} title="Kartu ringkas">
            <Icon name="grid" size={15} /> <span>Kartu</span>
          </button>
        </div>
        {d.resolvedActiveIds.length > 0 && (
          <button
            className="btn sm"
            onClick={() => d.mutateMany(
              d.resolvedActiveIds,
              (i, ts) => ({ ...i, isArchived: true, archivedAt: ts }),
              `${d.resolvedActiveIds.length} tiket selesai diarsipkan (tetap dihitung dalam KPI).`,
            )}
          >
            Arsipkan selesai ({d.resolvedActiveIds.length})
          </button>
        )}
      </div>

      {!d.loaded ? (
        <Skeleton rows={5} />
      ) : d.list.length === 0 ? (
        <EmptyState
          title={d.items.length ? "Tidak ada tiket yang cocok" : "Belum ada tiket"}
          hint={d.items.length ? "Ubah filter atau kata kunci pencarian." : "Tempel notifikasi WhatsApp atau muat contoh untuk mulai."}
          action={!d.items.length && d.canTicket
            ? <button className="btn primary sm" onClick={d.loadSample}>Muat contoh tiket</button>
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
          Mode pemantauan: akun ini melihat data sesuai area dan hak aksesnya.
        </p>
      )}
    </div>
  );
}
