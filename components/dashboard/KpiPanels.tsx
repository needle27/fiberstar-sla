"use client";

import type { KpiPeriod } from "@/lib/types";
import { KPI_PERIODS, SLA_TARGET, formatDurationShort, neededForSlaTarget } from "@/lib/sla";
import type { Kpi, TeamKpi } from "@/lib/sla";

const fmtPct = (v: number | null) => (v == null ? "–" : `${v.toFixed(v === 100 ? 0 : 1)}%`);
const kpiTone = (v: number | null) => (v == null ? "na" : v >= SLA_TARGET ? "good" : "bad");

export function KpiPanel({
  all,
  period,
  onPeriod,
  onCopyWA,
  onExportCsv,
}: {
  all: Kpi;
  period: KpiPeriod;
  onPeriod: (p: KpiPeriod) => void;
  onCopyWA: () => void;
  onExportCsv: () => void;
}) {
  const neededArea = neededForSlaTarget(all.met, all.breached);

  return (
    <section className="kpi">
      <div className="kpi-head">
        <div>
          <div className="kpi-title">Ringkasan SLA & Tiket</div>
          <div className="kpi-target">Target SLA {SLA_TARGET}% · termasuk tiket yang diarsipkan</div>
        </div>
        <div className="kpi-controls">
          <div className="seg" role="tablist" aria-label="Periode KPI">
            {KPI_PERIODS.map((p) => (
              <button
                key={p.key}
                className={`seg-btn ${period === p.key ? "on" : ""}`}
                onClick={() => onPeriod(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="row">
            <button className="btn sm" onClick={onCopyWA}>Salin rekap WA</button>
            <button className="btn sm" onClick={onExportCsv}>Ekspor CSV</button>
          </div>
        </div>
      </div>

      <div className="kpi-main">
        <div className={`kpi-big k-${kpiTone(all.pct)}`}>
          <span className="kpi-num">{fmtPct(all.pct)}</span>
          <span className="kpi-lbl">
            {all.pct == null
              ? "Belum ada tiket selesai"
              : all.pct >= SLA_TARGET
                ? "Target tercapai"
                : `Perlu ${neededArea} tiket tepat waktu lagi untuk mencapai ${SLA_TARGET}%`}
          </span>
          <div className="kpi-bar">
            <i style={{ width: `${all.pct ?? 0}%` }} />
            <u style={{ left: `${SLA_TARGET}%` }} />
          </div>
        </div>
        <div className="kpi-stats">
          <div><b>{all.total}</b><span>Total tiket</span></div>
          <div className="s-good"><b>{all.met}</b><span>Sesuai SLA</span></div>
          <div className="s-bad"><b>{all.breached}</b><span>Terlambat</span></div>
          <div><b>{formatDurationShort(all.mttrSeconds)}</b><span>MTTR</span></div>
          <div><b>{all.running}</b><span>Berjalan</span></div>
          <div><b>{all.paused}</b><span>Ditahan</span></div>
        </div>
      </div>
    </section>
  );
}

export function LeaderboardPanel({ teams, onCopyTeamWA }: { teams: TeamKpi[]; onCopyTeamWA: (t: TeamKpi) => void }) {
  const topTeam = teams.find((t) => t.rank === 1 && (t.pct ?? 0) >= SLA_TARGET);
  const onTargetCount = teams.filter((t) => (t.pct ?? 0) >= SLA_TARGET).length;

  return (
    <section className="kpi">
      <div className="team-sec-head">
        <div className="kpi-title">Peringkat Tim</div>
        {teams.length > 0 && (
          <span className="team-sec-meta">
             {onTargetCount} dari {teams.length} tim mencapai target ≥{SLA_TARGET}%
          </span>
        )}
      </div>

      {topTeam && (
        <div className="spotlight">
          <div className="spot-left">
            <div className="spot-badge">Performa tertinggi · #{topTeam.rank}</div>
            <div className="spot-name" title={topTeam.team}>{topTeam.team}</div>
            <div className="spot-meta">
              <b>{fmtPct(topTeam.pct)} SLA</b> · {topTeam.met} tiket tepat waktu · MTTR {formatDurationShort(topTeam.mttrSeconds)} · {topTeam.tierLabel}
            </div>
          </div>
          <button className="btn sm wa spot-btn" onClick={() => onCopyTeamWA(topTeam)}>
            Salin apresiasi (WA)
          </button>
        </div>
      )}

      {teams.length === 0 ? (
        <div className="kpi-empty">Belum ada data tim pada periode ini.</div>
      ) : (
        <div className="team-grid">
          {teams.map((t) => {
            const rankClass =
              t.rank === 1 && (t.pct ?? 0) >= SLA_TARGET
                ? "rk-1"
                : t.rank === 2 && (t.pct ?? 0) >= SLA_TARGET
                  ? "rk-2"
                  : t.rank === 3 && (t.pct ?? 0) >= SLA_TARGET
                    ? "rk-3"
                    : "";
            return (
              <div key={t.team} className={`team tier-${t.tier}`}>
                <div className="team-top">
                  <div className="team-id">
                    {t.rank != null && <span className={`rank-pill ${rankClass}`}>#{t.rank}</span>}
                    <span className="team-name" title={t.team}>{t.team}</span>
                    {t.code !== t.team && <span className="team-code" title="Kode tim">{t.code}</span>}
                  </div>
                  <span className={`team-pct tier-txt-${t.tier}`}>{fmtPct(t.pct)}</span>
                </div>

                <div className="team-tier-row">
                  <span className={`tier-badge tb-${t.tier}`}>{t.tierLabel}</span>
                  <button
                    className="team-wa-btn"
                    onClick={() => onCopyTeamWA(t)}
                    title="Salin pesan apresiasi WhatsApp untuk tim ini"
                  >
                    WA ↗
                  </button>
                </div>

                <div className="kpi-bar sm">
                  <i className={`tb-fill-${t.tier}`} style={{ width: `${t.pct ?? 0}%` }} />
                  <u style={{ left: `${SLA_TARGET}%` }} />
                </div>

                <div className="team-stats">
                  {t.met} tepat waktu · {t.breached} lewat SLA · {t.running + t.paused} berjalan · MTTR {formatDurationShort(t.mttrSeconds)}
                </div>

                <div className="team-motiv" title={t.motivation}>{t.motivation}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

