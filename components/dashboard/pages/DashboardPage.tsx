"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  KPI_PERIODS,
  SLA_TARGET,
  formatDurationShort,
  isCritical,
  isOverdue,
  neededForSlaTarget,
  signedRemaining,
} from "@/lib/sla";
import { useDashboard } from "../DashboardContext";
import { Icon, Skeleton } from "../ui";

function pctText(v: number | null) {
  if (v == null) return "–";
  return `${v.toFixed(v === 100 || v === 0 ? 0 : 1)}%`;
}

export function DashboardPage() {
  const d = useDashboard();
  const router = useRouter();
  const isSuper = d.me?.role === "SUPER_ADMIN";

  useEffect(() => {
    if (d.me && !isSuper) router.replace("/tickets");
  }, [d.me, isSuper, router]);

  const gap = useMemo(() => neededForSlaTarget(d.kAll.met, d.kAll.breached), [d.kAll.met, d.kAll.breached]);
  const totalFinal = d.kAll.met + d.kAll.breached;
  const health = useMemo(() => {
    if (d.kAll.pct == null) return { label: "BELUM ADA DATA", tone: "na" as const, desc: "Belum ada tiket final pada periode ini." };
    if (d.c.overdue > 0 || d.kAll.pct < 90) return { label: "KRITIS", tone: "bad" as const, desc: "Ada tiket over SLA / performa jauh di bawah target. Perlu tindakan segera." };
    if (d.c.critical > 0 || d.kAll.pct < SLA_TARGET || gap > 0) return { label: "WASPADA", tone: "warn" as const, desc: "SLA belum aman. Fokus cegah tiket baru telat dan kejar gap target." };
    return { label: "AMAN", tone: "good" as const, desc: "SLA memenuhi target dan tidak ada risiko kritis saat ini." };
  }, [d.kAll.pct, d.c.overdue, d.c.critical, gap]);

  const focusAction = useMemo(() => {
    if (d.c.overdue > 0) return "Prioritaskan pemulihan tiket Over SLA: minta update kendala, ETA, dan bantuan koordinator bila perlu.";
    if (d.c.critical > 0) return "Pantau tiket kritis (≤1 jam): pastikan tim on-site, ada progres terbaru, dan ETA jelas.";
    if (d.kAll.pct != null && gap > 0) return `Kejar gap: butuh +${gap} tiket selesai tepat waktu (tanpa breach baru) untuk tembus 95%.`;
    if (d.kAll.pct == null) return "Pastikan tiket berjalan diupdate dan ditutup dengan bukti/RFO agar KPI terbaca.";
    return "Pertahankan ritme: respon cepat, update rutin, dan tutup tiket dengan RFO rapi.";
  }, [d.c.overdue, d.c.critical, d.kAll.pct, gap]);

  const riskTeams = useMemo(() => d.kTeams.filter((t) => t.pct != null && t.pct < SLA_TARGET).slice(0, 3), [d.kTeams]);

  const waitingCount = useMemo(
    () => d.items.filter((i) => !i.isArchived && !i.isResolved && i.restoredAt != null).length,
    [d.items],
  );

  const kpiCards = [
    { label: "SLA", value: pctText(d.kAll.pct), tone: d.kAll.pct == null ? "na" : d.kAll.pct >= SLA_TARGET ? "good" : "warn", sub: d.kAll.pct == null ? "Belum ada tiket final" : d.kAll.pct >= SLA_TARGET ? `Target ${SLA_TARGET}% tercapai` : `Di bawah target ${SLA_TARGET}%` },
    { label: "Gap ke 95%", value: d.kAll.pct == null ? "–" : gap > 0 ? `+${gap}` : "0", tone: d.kAll.pct == null ? "na" : gap > 0 ? "warn" : "good", sub: gap > 0 ? "tiket on-time dibutuhkan" : "Tidak ada gap" },
    { label: "Total", value: String(d.kAll.total), tone: "na" as const, sub: `tiket (${d.periodLabel.toLowerCase()})` },
    { label: "Active", value: String(d.c.active), tone: d.c.active > 0 ? "warn" : "good", sub: "sedang berjalan" },
    { label: "≤1 Jam", value: String(d.c.critical), tone: d.c.critical > 0 ? "bad" : "good", sub: "kritis, perlu aksi" },
    { label: "Over SLA", value: String(d.c.overdue), tone: d.c.overdue > 0 ? "bad" : "good", sub: "aktif lewat deadline" },
    { label: "Waiting RFO", value: String(waitingCount), tone: waitingCount > 0 ? "warn" : "na", sub: "link up, menunggu RFO" },
    { label: "Hold", value: String(d.c.paused), tone: d.c.paused > 0 ? "warn" : "na", sub: "ditahan" },
    { label: "MTTR", value: formatDurationShort(d.kAll.mttrSeconds), tone: "na" as const, sub: "rata-rata perbaikan" },
  ] as const;

  const breakdown = useMemo(() => {
    const now = d.now;
    let running = 0;
    let waitingRfo = 0;
    for (const i of d.items) {
      if (i.isArchived || i.isResolved) continue;
      if (i.restoredAt != null) { waitingRfo++; continue; }
      if (i.isPaused) continue;
      if (isOverdue(i, now) || isCritical(i, now)) continue;
      running++;
    }
    return [
      { label: "Running (aman)", value: running, tone: "brand" },
      { label: "≤1 Jam", value: d.c.critical, tone: "crit" },
      { label: "Over SLA", value: d.c.overdue, tone: "crit" },
      { label: "Waiting RFO", value: waitingRfo, tone: "warn" },
      { label: "Hold", value: d.c.paused, tone: "warn" },
      { label: "Done", value: d.c.resolved, tone: "ok" },
      { label: "Done Over SLA", value: d.c.late, tone: "warn" },
      { label: "Archived", value: d.c.archived, tone: "muted" },
    ];
  }, [d.items, d.now, d.c]);
  const maxBreak = Math.max(1, ...breakdown.map((b) => b.value));

  type Attn = { id: string; ticket: string; site: string; team: string; reason: string; rem: number; tone: "crit" | "warn" | "info" };
  const attention = useMemo<Attn[]>(() => {
    const now = d.now;
    const rows: (Attn & { rank: number })[] = [];
    for (const i of d.items) {
      if (i.isArchived || i.isResolved) continue;
      const rem = signedRemaining(i, now);
      const over = isOverdue(i, now);
      const crit = isCritical(i, now);
      const waiting = i.restoredAt != null;
      const noTeam = !i.isPaused && !waiting && (!i.tim || i.tim === "-");
      const noUpdate = !i.isPaused && !waiting && (!i.actionItems || i.actionItems.length === 0);
      const paused = i.isPaused;
      let rank = 99;
      let reason = "";
      let tone: Attn["tone"] = "info";
      if (over && !waiting) { rank = 0; reason = "Over SLA"; tone = "crit"; }
      else if (crit) { rank = 1; reason = "≤1 jam tersisa"; tone = "warn"; }
      else if (waiting) { rank = 2; reason = "Waiting RFO"; tone = "warn"; }
      else if (noTeam) { rank = 3; reason = "Belum ada tim/PIC"; tone = "warn"; }
      else if (noUpdate) { rank = 4; reason = "Belum ada update"; tone = "info"; }
      else if (paused) { rank = 5; reason = "Sedang hold"; tone = "info"; }
      if (rank > 10) continue;
      rows.push({
        id: i.id,
        ticket: i.ticket || "-",
        site: i.title || i.location || "—",
        team: i.tim && i.tim !== "-" ? i.tim : "Belum ada tim",
        reason,
        rem,
        tone,
        rank,
      });
    }
    rows.sort((a, b) => a.rank - b.rank || a.rem - b.rem);
    return rows.slice(0, 8);
  }, [d.items, d.now]);

  const remLabel = (remSec: number) => {
    if (remSec < 0) return `Lewat ${formatDurationShort(Math.abs(remSec))}`;
    return `Sisa ${formatDurationShort(remSec)}`;
  };

  if (!d.me) return <div className="page"><Skeleton rows={4} /></div>;
  if (!isSuper) return <div className="page"><div className="empty-state"><div className="empty-title">Mengalihkan…</div></div></div>;

  return (
    <div className="page dash-page">
      <section className="panel dash-head">
        <div className="dash-head-left">
          <div className="eyebrow">Overview</div>
          <h2 className="dash-title">SLA Command Dashboard</h2>
          <p className="muted">Ringkasan untuk manajemen: status SLA, risiko, dan fokus aksi periode ini.</p>
        </div>
        <div className="dash-head-right">
          <select className="compact-select" aria-label="KPI period" value={d.period} onChange={(e) => d.setPeriod(e.target.value as typeof d.period)}>
            {KPI_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <button className="btn sm" onClick={() => void d.copyKpiWA()}><Icon name="chat" size={15} /> Copy rekap WA</button>
          <button className="btn sm" onClick={() => void d.pull()}><Icon name="refresh" size={15} /> Refresh</button>
        </div>
      </section>

      <section className={`panel dash-summary tone-${health.tone}`} aria-label="Ringkasan eksekutif">
        <div className="dash-summary-main">
          <div className="eyebrow">Ringkasan eksekutif · {d.periodLabel}</div>
          <div className="dash-summary-status">
            <span className={`dash-health-badge tone-${health.tone}`}>{health.label}</span>
            <span className="dash-summary-sla mono">SLA {pctText(d.kAll.pct)}</span>
            <span className="muted">(target {SLA_TARGET}%)</span>
          </div>
          <p className="dash-summary-desc">{health.desc}</p>
          <p className="dash-summary-focus"><b>Fokus hari ini:</b> {focusAction}</p>
        </div>
        <div className="dash-summary-facts">
          <div className="dash-fact"><span className="dash-fact-label">Gap ke 95%</span><span className="dash-fact-value mono">{d.kAll.pct == null ? "–" : gap > 0 ? `+${gap}` : "0"}</span><span className="dash-fact-sub">{gap > 0 ? "tiket tepat waktu lagi dibutuhkan" : "target sudah tercapai"}</span></div>
          <div className="dash-fact"><span className="dash-fact-label">Tepat waktu / tiket final</span><span className="dash-fact-value mono">{d.kAll.met}/{totalFinal || 0}</span><span className="dash-fact-sub">{d.kAll.breached} breach (lewat SLA)</span></div>
          <div className="dash-fact"><span className="dash-fact-label">Risiko aktif (live)</span><span className="dash-fact-value mono">{d.c.overdue + d.c.critical}</span><span className="dash-fact-sub">{d.c.overdue} over SLA · {d.c.critical} kritis ≤1 jam</span></div>
          <div className="dash-fact"><span className="dash-fact-label">MTTR rata-rata</span><span className="dash-fact-value mono">{formatDurationShort(d.kAll.mttrSeconds)}</span><span className="dash-fact-sub">waktu perbaikan tiket</span></div>
        </div>
        {riskTeams.length > 0 && (
          <div className="dash-summary-risk">Tim di bawah 95%: {riskTeams.map((t) => `${t.team} (${pctText(t.pct)})`).join(", ")}.</div>
        )}
      </section>

      <section className="dash-kpis" aria-label="KPI utama">
        {kpiCards.map((k) => (
          <div className={`dash-kpi tone-${k.tone}`} key={k.label}>
            <span className="dash-kpi-label">{k.label}</span>
            <span className="dash-kpi-value mono">{k.value}</span>
            <span className="dash-kpi-sub">{k.sub}</span>
          </div>
        ))}
      </section>
      <p className="dash-note muted small">Catatan baca cepat: <b>SLA</b> = tiket tepat waktu / tiket final. <b>Gap +N</b> = tambahan tiket on-time agar capai 95%. <b>Over SLA</b> = aktif & sudah lewat deadline. <b>MTTR</b> = rata-rata durasi perbaikan.</p>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Komposisi</div><h3 className="panel-title">Breakdown status (saat ini)</h3></div>
            <span className="muted small">Live</span>
          </div>
          <div className="dash-bars">
            {breakdown.map((b) => (
              <div className="dash-bar-row" key={b.label}>
                <span className="dash-bar-label">{b.label}</span>
                <div className="dash-bar-track"><i className={`dash-bar-fill bar-${b.tone}`} style={{ width: `${(b.value / maxBreak) * 100}%` }} /></div>
                <span className="dash-bar-val mono">{b.value}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Perlu perhatian</div><h3 className="panel-title">Prioritas aksi</h3></div>
            <button className="btn sm ghost" onClick={() => router.push("/tickets")}>Buka Tickets <Icon name="chevron" size={14} /></button>
          </div>
          {!d.loaded ? <Skeleton rows={4} /> : attention.length === 0 ? (
            <div className="empty-state"><div className="empty-title">Tidak ada tiket prioritas</div><div className="empty-hint">Semua tiket aktif aman untuk saat ini.</div></div>
          ) : (
            <div className="dash-attention">
              {attention.map((x) => (
                <button className="dash-attn-row" key={x.id} onClick={() => d.setDetailId(x.id)}>
                  <span className={`dash-attn-dot is-${x.tone}`} />
                  <span className="dash-attn-main">
                    <span className="dash-attn-ticket mono">{x.ticket}</span>
                    <span className="dash-attn-site">{x.site}</span>
                    <span className="dash-attn-meta muted">{x.team} · {remLabel(x.rem)}</span>
                  </span>
                  <span className={`pill ${x.tone === "crit" || x.tone === "warn" ? "warn" : "muted"}`}>{x.reason}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><div className="eyebrow">Performa tim</div><h3 className="panel-title">Snapshot tim (periode: {d.periodLabel.toLowerCase()})</h3></div>
          <button className="btn sm ghost" onClick={() => router.push("/teams")}>Lihat semua <Icon name="chevron" size={14} /></button>
        </div>
        {d.kTeams.length === 0 ? (
          <div className="empty-state"><div className="empty-title">Belum ada data tim</div></div>
        ) : (
          <div className="dash-teams">
            {d.kTeams.slice(0, 6).map((t) => (
              <div className="dash-team-row" key={t.code}>
                <span className="dash-team-name"><b>{t.team}</b><small className="muted">{t.code}</small></span>
                <span className={`dash-team-sla mono ${t.pct != null && t.pct < SLA_TARGET ? "is-bad" : "is-good"}`}>{pctText(t.pct)}</span>
                <span className="dash-team-meta muted mono">{t.met}✓ {t.breached}✕ · MTTR {formatDurationShort(t.mttrSeconds)}</span>
                <span className={`pill ${t.pct == null ? "muted" : t.pct >= SLA_TARGET ? "teal" : "warn"}`}>{t.tierLabel}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
