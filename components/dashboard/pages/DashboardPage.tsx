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
    if (d.kAll.pct == null) return { label: "Belum Ada Data", tone: "na" as const, desc: "Belum ada tiket selesai pada periode ini." };
    if (d.c.overdue > 0 || d.kAll.pct < 90) return { label: "Kritis", tone: "bad" as const, desc: "Ada tiket lewat SLA atau capaian jauh di bawah target. Perlu tindakan segera." };
    if (d.c.critical > 0 || d.kAll.pct < SLA_TARGET || gap > 0) return { label: "Perlu Perhatian", tone: "warn" as const, desc: "Capaian SLA belum aman. Cegah tiket baru terlambat dan kejar selisih target." };
    return { label: "Aman", tone: "good" as const, desc: "SLA memenuhi target dan tidak ada risiko kritis saat ini." };
  }, [d.kAll.pct, d.c.overdue, d.c.critical, gap]);

  const focusAction = useMemo(() => {
    if (d.c.overdue > 0) return "Pulihkan tiket lewat SLA: minta progres terbaru, kendala, dan ETA yang jelas.";
    if (d.c.critical > 0) return "Pantau tiket kritis (≤1 jam): pastikan tim on-site, ada progres terbaru, dan ETA jelas.";
    if (d.kAll.pct != null && gap > 0) return `Tutup selisih target: perlu +${gap} tiket selesai tepat waktu (tanpa breach baru) untuk mencapai 95%.`;
    if (d.kAll.pct == null) return "Pastikan tiket berjalan diperbarui dan ditutup dengan RFO/bukti yang lengkap.";
    return "Pertahankan ritme: respons cepat, pembaruan rutin, dan penutupan tiket dengan RFO lengkap.";
  }, [d.c.overdue, d.c.critical, d.kAll.pct, gap]);

  const riskTeams = useMemo(() => d.kTeams.filter((t) => t.pct != null && t.pct < SLA_TARGET).slice(0, 3), [d.kTeams]);

  const waitingCount = useMemo(
    () => d.items.filter((i) => !i.isArchived && !i.isResolved && i.restoredAt != null).length,
    [d.items],
  );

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
      { key: "running", label: "Sedang dikerjakan", value: running, color: "var(--brand)" },
      { key: "critical", label: "Kritis (≤1 jam)", value: d.c.critical, color: "#f59e0b" },
      { key: "overdue", label: "Lewat SLA", value: d.c.overdue, color: "var(--crit)" },
      { key: "waiting", label: "Menunggu RFO", value: waitingRfo, color: "#8b5cf6" },
      { key: "paused", label: "Ditahan (Hold)", value: d.c.paused, color: "#64748b" },
      { key: "resolved", label: "Selesai", value: d.c.resolved, color: "var(--ok)" },
    ];
  }, [d.items, d.now, d.c]);

  const totalBreak = Math.max(1, breakdown.reduce((s, b) => s + b.value, 0));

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
      if (over && !waiting) { rank = 0; reason = "Lewat SLA"; tone = "crit"; }
      else if (crit) { rank = 1; reason = "≤1 jam tersisa"; tone = "warn"; }
      else if (waiting) { rank = 2; reason = "Menunggu RFO"; tone = "warn"; }
      else if (noTeam) { rank = 3; reason = "Belum ada tim"; tone = "warn"; }
      else if (noUpdate) { rank = 4; reason = "Belum ada pembaruan"; tone = "info"; }
      else if (paused) { rank = 5; reason = "Ditahan (hold)"; tone = "info"; }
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

  const pct = d.kAll.pct;
  const pctWidth = pct == null ? 0 : Math.max(0, Math.min(100, pct));

  return (
    <div className="page dash-page">
      <section className="panel dash-head">
        <div className="dash-head-left">
          <h2 className="dash-title">Dashboard SLA</h2>
          <p className="muted">Status SLA, risiko, dan fokus tindakan periode ini.</p>
        </div>
        <div className="dash-head-right">
          <select className="compact-select" aria-label="Periode KPI" value={d.period} onChange={(e) => d.setPeriod(e.target.value as typeof d.period)}>
            {KPI_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <button className="btn sm" onClick={() => void d.copyKpiWA()}><Icon name="chat" size={15} /> Salin rekap WA</button>
          <button className="btn sm" onClick={() => void d.pull()}><Icon name="refresh" size={15} /> Muat ulang</button>
        </div>
      </section>

      <section className={`panel dash-hero tone-${health.tone}`} aria-label="Status SLA">
        <div className="dash-hero-main">
          <div className="dash-hero-top">
            <div>
              <div className="eyebrow">Periode: {d.periodLabel}</div>
              <div className="dash-hero-status">
                <span className={`dash-health-badge tone-${health.tone}`}>{health.label}</span>
              </div>
            </div>
            <div className="dash-hero-pct">
              <div className="dash-hero-pct-label">Capaian SLA</div>
              <div className="dash-hero-pct-value mono">{pctText(pct)}</div>
              <div className="dash-hero-pct-target muted">Target {SLA_TARGET}%</div>
            </div>
          </div>

          <div className="dash-gauge" aria-label="Progres ke target SLA">
            <div className="dash-gauge-track">
              <div className={`dash-gauge-fill tone-${health.tone}`} style={{ width: `${pctWidth}%` }} />
              <div className="dash-gauge-target" style={{ left: `${SLA_TARGET}%` }} title={`Target ${SLA_TARGET}%`}>
                <span className="dash-gauge-target-line" />
                <span className="dash-gauge-target-label">95%</span>
              </div>
            </div>
            <div className="dash-gauge-scale"><span>0%</span><span>Target 95%</span><span>100%</span></div>
          </div>

          <p className="dash-summary-desc">{health.desc}</p>
          <p className="dash-summary-focus"><b>Fokus tindakan:</b> {focusAction}</p>
        </div>

        <div className="dash-hero-stats">
          <div className="dash-stat">
            <span className="dash-stat-value mono">{d.kAll.met}<span className="dash-stat-denom">/{totalFinal || 0}</span></span>
            <span className="dash-stat-label">Tiket tepat waktu</span>
            <span className="dash-stat-sub muted">{d.kAll.breached} tiket lewat SLA</span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-value mono">{d.kAll.pct == null ? "–" : gap > 0 ? `+${gap}` : "0"}</span>
            <span className="dash-stat-label">Selisih ke 95%</span>
            <span className="dash-stat-sub muted">{gap > 0 ? "tiket tepat waktu lagi dibutuhkan" : "target tercapai"}</span>
          </div>
          <div className="dash-stat">
            <span className={`dash-stat-value mono ${d.c.overdue + d.c.critical > 0 ? "is-bad" : ""}`}>{d.c.overdue + d.c.critical}</span>
            <span className="dash-stat-label">Tiket berisiko (aktif)</span>
            <span className="dash-stat-sub muted">{d.c.overdue} lewat SLA · {d.c.critical} kritis ≤1 jam</span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-value mono">{formatDurationShort(d.kAll.mttrSeconds)}</span>
            <span className="dash-stat-label">Rata-rata perbaikan</span>
            <span className="dash-stat-sub muted">MTTR periode ini</span>
          </div>
        </div>

        {riskTeams.length > 0 && (
          <div className="dash-summary-risk">Tim di bawah 95%: {riskTeams.map((t) => `${t.team} (${pctText(t.pct)})`).join(", ")}.</div>
        )}
      </section>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <div><h3 className="panel-title">Komposisi tiket</h3><p className="muted small">Distribusi status tiket saat ini.</p></div>
            <span className="muted small">Total {d.items.filter((i) => !i.isArchived).length} tiket aktif/selesai</span>
          </div>
          <div className="dash-stack" aria-label="Komposisi status tiket">
            {breakdown.map((b) => (
              <div
                key={b.key}
                className="dash-stack-seg"
                style={{ width: `${(b.value / totalBreak) * 100}%`, background: b.color }}
                title={`${b.label}: ${b.value}`}
              />
            ))}
          </div>
          <div className="dash-legend">
            {breakdown.map((b) => (
              <div className="dash-legend-item" key={b.key}>
                <span className="dash-legend-dot" style={{ background: b.color }} />
                <span className="dash-legend-label">{b.label}</span>
                <span className="dash-legend-val mono">{b.value}</span>
              </div>
            ))}
          </div>
          <div className="dash-legend-foot muted small">Menunggu RFO: {waitingCount} tiket (link up, menunggu penutupan).</div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><h3 className="panel-title">Prioritas tindakan</h3><p className="muted small">Tiket yang perlu ditindak lebih dulu.</p></div>
            <button className="btn sm ghost" onClick={() => router.push("/tickets")}>Buka tiket <Icon name="chevron" size={14} /></button>
          </div>
          {!d.loaded ? <Skeleton rows={4} /> : attention.length === 0 ? (
            <div className="empty-state"><div className="empty-title">Tidak ada tiket prioritas</div><div className="empty-hint">Tidak ada tiket yang perlu tindakan mendesak saat ini.</div></div>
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
          <div><h3 className="panel-title">Performa tim</h3><p className="muted small">Capaian SLA per tim pada periode {d.periodLabel.toLowerCase()}.</p></div>
          <button className="btn sm ghost" onClick={() => router.push("/teams")}>Lihat semua <Icon name="chevron" size={14} /></button>
        </div>
        {d.kTeams.length === 0 ? (
          <div className="empty-state"><div className="empty-title">Belum ada data tim</div></div>
        ) : (
          <div className="dash-teams">
            {d.kTeams.slice(0, 6).map((t) => {
              const p = t.pct ?? 0;
              const w = Math.max(0, Math.min(100, p));
              const below = t.pct != null && t.pct < SLA_TARGET;
              return (
                <div className="dash-team-row" key={t.code}>
                  <span className="dash-team-name"><b>{t.team}</b><small className="muted">{t.code}</small></span>
                  <div className="dash-team-bar-wrap">
                    <div className="dash-team-bar-track">
                      <div className={`dash-team-bar-fill ${below ? "is-bad" : "is-good"}`} style={{ width: `${w}%` }} />
                      <div className="dash-team-bar-target" style={{ left: `${SLA_TARGET}%` }} />
                    </div>
                  </div>
                  <span className={`dash-team-sla mono ${below ? "is-bad" : "is-good"}`}>{pctText(t.pct)}</span>
                  <span className="dash-team-meta muted mono">{t.met} tepat waktu · {t.breached} lewat</span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
