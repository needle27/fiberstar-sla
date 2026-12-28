"use client";

import { useEffect, useMemo, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FILTER_SPECS } from "@/lib/filters";
import { KPI_PERIODS, SLA_TARGET, filterByDateRange, formatDurationShort } from "@/lib/sla";
import type { Filter, Sort } from "@/lib/types";
import { useDashboard, useOverlayActions } from "../DashboardContext";
import { TicketCard, TicketRow } from "../TicketViews2";
import { EmptyState, Icon, Skeleton } from "../ui";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v: string | null) => (v && DATE_RE.test(v) ? v : "");

export function TicketsPage() {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const urlFrom = validDate(searchParams.get("from"));
    const urlTo = validDate(searchParams.get("to"));
    if (urlFrom || urlTo) {
      d.setDateFrom(urlFrom);
      d.setDateTo(urlTo);
    } else if (d.dateFrom || d.dateTo) {
      const params = new URLSearchParams(searchParams.toString());
      if (d.dateFrom) params.set("from", d.dateFrom);
      if (d.dateTo) params.set("to", d.dateTo);
      const qs = params.toString();
      if (qs) router.replace(`${pathname}?${qs}`, { scroll: false });
    }
  }, [d, pathname, router, searchParams]);

  const setDates = (nextFrom: string, nextTo: string) => {
    d.setDateFrom(nextFrom);
    d.setDateTo(nextTo);
    const params = new URLSearchParams(searchParams.toString());
    if (nextFrom) params.set("from", nextFrom);
    else params.delete("from");
    if (nextTo) params.set("to", nextTo);
    else params.delete("to");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const list = useMemo(
    () => filterByDateRange(d.list, d.dateFrom, d.dateTo),
    [d.list, d.dateFrom, d.dateTo],
  );
  const hasDateFilter = Boolean(d.dateFrom || d.dateTo);

  const telemetry = [
    { label: "SLA", value: d.kAll.pct == null ? "–" : `${d.kAll.pct.toFixed(d.kAll.pct === 100 ? 0 : 1)}%`, tone: d.kAll.pct == null ? "na" : d.kAll.pct >= SLA_TARGET ? "good" : "warn", title: `KPI (${d.periodLabel})` },
    { label: "Total KPI", value: String(d.kAll.total), tone: "na", title: `Total tiket pada periode KPI (${d.periodLabel})` },
    { label: "Running", value: String(d.c.active), tone: "na" },
    { label: "≤1 Jam", value: String(d.c.critical), tone: d.c.critical ? "warn" : "na" },
    { label: "Over SLA", value: String(d.c.overdue), tone: d.c.overdue ? "bad" : "na" },
    { label: "Done Over SLA", value: String(d.c.late), tone: "na" },
    { label: "Hold", value: String(d.c.paused), tone: d.c.paused ? "warn" : "na" },
    { label: "Done", value: String(d.c.resolved), tone: "na" },
    { label: "MTTR", value: formatDurationShort(d.kAll.mttrSeconds), tone: "na", title: `MTTR periode KPI (${d.periodLabel})` },
  ];

  return (
    <div className="page tickets-page">
      <section className="telemetry" aria-label={`Ringkasan KPI (${d.periodLabel})`}>
        <div className="tele-scroll">
          {telemetry.map((t) => (
            <div className={`tele-item t-${t.tone}`} key={t.label} title={t.title}>
              <span className="tele-label">{t.label}</span>
              <span className="tele-value mono">{t.value}</span>
            </div>
          ))}
        </div>
        <div className="tele-tools">
          <span className="tele-scope">KPI ({d.periodLabel})</span>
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

      <div className="filter-bar" role="group" aria-label="Filter status tiket">
        {FILTER_SPECS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={d.filter === f.key}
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
            placeholder="Cari tiket, lokasi, device, PIC, tim…"
            value={d.query}
            onChange={(e) => d.setQuery(e.target.value)}
          />
        </label>
        <select className="compact-select" value={d.sort} onChange={(e) => d.setSort(e.target.value as Sort)} aria-label="Urutkan tiket">
          <option value="urgent">Paling mendesak</option>
          <option value="newest">Terbaru</option>
          <option value="ticket">Nomor tiket</option>
        </select>
        <div className="date-filter" role="group" aria-label="Filter tanggal tiket">
          <label>
            <span>Dari</span>
            <input
              type="date"
              value={d.dateFrom}
              max={d.dateTo || undefined}
              onChange={(e) => setDates(e.target.value, d.dateTo)}
              aria-label="Tanggal mulai tiket dibuka"
            />
          </label>
          <label>
            <span>Sampai</span>
            <input
              type="date"
              value={d.dateTo}
              min={d.dateFrom || undefined}
              onChange={(e) => setDates(d.dateFrom, e.target.value)}
              aria-label="Tanggal akhir tiket dibuka"
            />
          </label>
          {hasDateFilter && (
            <button type="button" className="btn sm" onClick={() => setDates("", "")}>
              Reset tanggal
            </button>
          )}
        </div>
        <div className="seg" role="group" aria-label="Mode tampilan">
          <button className={`seg-btn${d.viewMode === "compact" ? " on" : ""}`} aria-pressed={d.viewMode === "compact"} onClick={() => d.switchView("compact")} title="Daftar ringkas">
            <Icon name="list" size={15} /> <span>Daftar</span>
          </button>
          <button className={`seg-btn${d.viewMode === "card" ? " on" : ""}`} aria-pressed={d.viewMode === "card"} onClick={() => d.switchView("card")} title="Kartu ringkas">
            <Icon name="grid" size={15} /> <span>Kartu</span>
          </button>
        </div>
        {d.resolvedActiveIds.length > 0 && (
          <button
            className="btn sm"
            onClick={() => d.mutateMany(
              d.resolvedActiveIds,
              (i, ts) => ({ ...i, isArchived: true, archivedAt: ts }),
              `${d.resolvedActiveIds.length} tiket done diarsipkan (tetap dihitung di KPI).`,
            )}
          >
            Arsipkan done ({d.resolvedActiveIds.length})
          </button>
        )}
      </div>

      {!d.loaded ? (
        <Skeleton rows={5} />
      ) : list.length === 0 ? (
        <EmptyState
          title={d.items.length ? "Tidak ada tiket yang cocok" : "Belum ada tiket"}
          hint={d.items.length ? "Ubah filter, tanggal, atau kata kunci pencarian." : "Tempel notifikasi WhatsApp atau muat contoh untuk memulai."}
          action={d.items.length
            ? <button className="btn primary sm" onClick={() => { d.setFilter("all"); d.setQuery(""); setDates("", ""); }}>Reset filter</button>
            : d.canTicket
              ? <button className="btn primary sm" onClick={d.loadSample}>Muat contoh tiket</button>
              : undefined}
        />
      ) : d.viewMode === "compact" ? (
        <div className="ticket-list">
          {list.map((i) => (
            <TicketRow
              key={i.id}
              i={i}
              onOpen={overlay.setDetailId}
              teamMap={d.teamMap}
              canTicket={d.canTicket}
              copyFollowUp={d.copyFollowUp}
              toggleArchive={d.toggleArchive}
            />
          ))}
        </div>
      ) : (
        <div className="ticket-cards">
          {list.map((i) => (
            <TicketCard
              key={i.id}
              i={i}
              onOpen={overlay.setDetailId}
              teamMap={d.teamMap}
              canTicket={d.canTicket}
              copyFollowUp={d.copyFollowUp}
              toggleArchive={d.toggleArchive}
            />
          ))}
        </div>
      )}

      {!d.canTicket && (
        <p className="mode-note">
          Mode lihat saja: akun ini hanya dapat melihat data sesuai area dan hak akses.
        </p>
      )}
    </div>
  );
}
