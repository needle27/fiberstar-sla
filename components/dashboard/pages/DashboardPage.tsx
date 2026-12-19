"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  KPI_PERIODS,
  SLA_TARGET,
  formatDurationShort,
  isCritical,
  isOverdue,
  neededForSlaTarget,
  signedRemaining,
  totalPausedSec,
} from "@/lib/sla";
import { formatTeamDisplay, splitTeamCodes } from "@/lib/teams";
import type { Incident } from "@/lib/types";
import { useDashboard } from "../DashboardContext";
import { Icon, Skeleton } from "../ui";

function pctText(v: number | null) {
  if (v == null) return "–";
  return `${v.toFixed(v === 100 || v === 0 ? 0 : 1)}%`;
}

type RiskKey = "all" | "overdue" | "critical" | "no_team" | "no_update" | "waiting_rfo" | "hold";
type Insight = {
  id: string;
  tone: "crit" | "warn" | "info" | "good";
  title: string;
  detail: string;
  evidence: string;
  action?: string;
  filter?: RiskKey;
  teamCode?: string;
};

function ageHours(now: number, i: Incident) {
  return Math.max(0, (now - i.openedAt) / 3600000);
}

function hasUpdate(i: Incident) {
  return Array.isArray(i.actionItems) && i.actionItems.some((x) => String(x).trim().length > 0);
}

function noTeam(i: Incident) {
  return splitTeamCodes(i.tim).length === 0;
}

function waitingRfo(i: Incident) {
  return !i.isResolved && i.restoredAt != null && !i.isArchived;
}


export function DashboardPage() {
  const d = useDashboard();
  const router = useRouter();
  const isSuper = d.me?.role === "SUPER_ADMIN";
  const [riskFilter, setRiskFilter] = useState<RiskKey>("all");
  const [teamFocus, setTeamFocus] = useState<string>("all");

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

  const activeItems = useMemo(() => d.items.filter((i) => !i.isArchived && !i.isResolved), [d.items]);

  const metrics = useMemo(() => {
    const now = d.now;
    let noTeamCount = 0;
    let noUpdateCount = 0;
    let waiting = 0;
    let holdLong = 0;
    let critical = 0;
    let overdue = 0;
    let hold = 0;
    let oldestOverdue: { id: string; ticket: string; rem: number } | null = null;
    let oldestWaiting: { id: string; ticket: string; hours: number } | null = null;
    const reasonMap = new Map<string, number>();

    for (const i of activeItems) {
      const rem = signedRemaining(i, now);
      const over = isOverdue(i, now);
      const crit = isCritical(i, now);
      const wait = waitingRfo(i);
      const nt = noTeam(i);
      const nu = !hasUpdate(i);
      const paused = i.isPaused;

      if (over && !wait) {
        overdue++;
        if (!oldestOverdue || rem < oldestOverdue.rem) oldestOverdue = { id: i.id, ticket: i.ticket || "-", rem };
      }
      if (crit) critical++;
      if (wait) {
        waiting++;
        const hrs = i.restoredAt ? Math.max(0, (now - i.restoredAt) / 3600000) : 0;
        if (!oldestWaiting || hrs > oldestWaiting.hours) oldestWaiting = { id: i.id, ticket: i.ticket || "-", hours: hrs };
      }
      if (paused) {
        hold++;
        const holdSec = totalPausedSec(i, now);
        if (holdSec >= 3600) holdLong++;
        const reason = (i.holdReason || "").trim();
        if (reason) {
          const key = reason.toLowerCase();
          reasonMap.set(key, (reasonMap.get(key) || 0) + 1);
        }
      }
      if (nt && !wait) noTeamCount++;
      if (nu && !paused && !wait) noUpdateCount++;
    }

    const topReasons = [...reasonMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([reason, count]) => ({ reason, count }));

    return { noTeamCount, noUpdateCount, waiting, holdLong, critical, overdue, hold, oldestOverdue, oldestWaiting, topReasons };
  }, [activeItems, d.now]);

  const breakdown = useMemo(() => {
    const now = d.now;
    let running = 0;
    let waiting = 0;
    for (const i of d.items) {
      if (i.isArchived || i.isResolved) continue;
      if (i.restoredAt != null) { waiting++; continue; }
      if (i.isPaused) continue;
      if (isOverdue(i, now) || isCritical(i, now)) continue;
      running++;
    }
    return [
      { key: "running", label: "Sedang dikerjakan", value: running, color: "var(--brand)" },
      { key: "critical", label: "Kritis (≤1 jam)", value: d.c.critical, color: "#f59e0b" },
      { key: "overdue", label: "Lewat SLA", value: d.c.overdue, color: "var(--crit)" },
      { key: "waiting", label: "Menunggu RFO", value: waiting, color: "#8b5cf6" },
      { key: "paused", label: "Ditahan (Hold)", value: d.c.paused, color: "#64748b" },
      { key: "resolved", label: "Selesai", value: d.c.resolved, color: "var(--ok)" },
    ];
  }, [d.items, d.now, d.c]);
  const totalBreak = Math.max(1, breakdown.reduce((s, b) => s + b.value, 0));

  const bottlenecks = useMemo(() => {
    const now = d.now;
    // stage funnel among active (non-archived, non-resolved)
    const active = d.items.filter((i) => !i.isArchived && !i.isResolved);
    const stage = {
      noTeam: 0,
      noUpdate: 0,
      inProgress: 0,
      critical: 0,
      overdue: 0,
      waitingRfo: 0,
      hold: 0,
    };
    for (const i of active) {
      if (waitingRfo(i)) { stage.waitingRfo++; continue; }
      if (i.isPaused) { stage.hold++; continue; }
      if (isOverdue(i, now)) { stage.overdue++; continue; }
      if (isCritical(i, now)) { stage.critical++; continue; }
      if (noTeam(i)) { stage.noTeam++; continue; }
      if (!hasUpdate(i)) { stage.noUpdate++; continue; }
      stage.inProgress++;
    }
    const max = Math.max(1, ...Object.values(stage));
    return { stage, max, total: active.length };
  }, [d.items, d.now]);

  const insights = useMemo<Insight[]>(() => {
    const out: Insight[] = [];
    const now = d.now;
    const m = metrics;

    if (m.overdue > 0) {
      out.push({
        id: "overdue",
        tone: "crit",
        title: "Tiket lewat SLA masih aktif",
        detail: "Tiket ini sudah melewati batas SLA dan masih berjalan. Ini berdampak langsung pada capaian SLA periode.",
        evidence: `${m.overdue} tiket lewat SLA${m.oldestOverdue ? ` · terparah: ${m.oldestOverdue.ticket} (lewat ${formatDurationShort(Math.abs(m.oldestOverdue.rem))})` : ""}`,
        action: "Minta update kendala + ETA, eskalasi koordinator.",
        filter: "overdue",
      });
    }
    if (m.critical > 0) {
      out.push({
        id: "critical",
        tone: "warn",
        title: "Tiket kritis mendekati batas SLA",
        detail: "Sisa waktu ≤ 1 jam. Tanpa tindakan cepat, tiket ini akan menjadi breach.",
        evidence: `${m.critical} tiket kritis`,
        action: "Pastikan tim on-site dan progres terakhir jelas.",
        filter: "critical",
      });
    }
    if (m.noTeamCount > 0) {
      out.push({
        id: "noteam",
        tone: "warn",
        title: "Tiket belum memiliki tim/PIC",
        detail: "Tiket tanpa owner cenderung terlambat ditangani dan sulit dipantau.",
        evidence: `${m.noTeamCount} tiket belum ada tim`,
        action: "Assign tim/PIC segera.",
        filter: "no_team",
      });
    }
    if (m.noUpdateCount > 0) {
      out.push({
        id: "noupdate",
        tone: "warn",
        title: "Tiket aktif tanpa pembaruan progres",
        detail: "Belum ada catatan update. Risiko bottleneck tidak terlihat sampai terlambat.",
        evidence: `${m.noUpdateCount} tiket belum ada update`,
        action: "Minta update progres pertama + kendala.",
        filter: "no_update",
      });
    }
    if (m.waiting > 0) {
      out.push({
        id: "waiting",
        tone: "info",
        title: "Tiket menunggu RFO (SLA berhenti, belum close)",
        detail: "Link up sudah terjadi, tetapi penutupan/RFO belum selesai. Ini menahan administrasi tiket.",
        evidence: `${m.waiting} tiket menunggu RFO${m.oldestWaiting ? ` · terlama: ${m.oldestWaiting.ticket} (${formatDurationShort(Math.round(m.oldestWaiting.hours * 3600))})` : ""}`,
        action: "Lengkapi RFO dan close tiket.",
        filter: "waiting_rfo",
      });
    }
    if (m.hold > 0) {
      out.push({
        id: "hold",
        tone: "info",
        title: "Tiket sedang ditahan (Hold)",
        detail: "SLA berhenti saat hold, tetapi durasi tunggu tetap perlu dikontrol.",
        evidence: `${m.hold} tiket hold${m.holdLong ? ` · ${m.holdLong} di antaranya ≥ 1 jam` : ""}${m.topReasons[0] ? ` · alasan terbanyak: ${m.topReasons[0].reason} (${m.topReasons[0].count})` : ""}`,
        action: "Review alasan hold dan resume saat blocker selesai.",
        filter: "hold",
      });
    }

    // team bottleneck
    const weakTeams = d.kTeams.filter((t) => t.breached > 0 || (t.pct != null && t.pct < SLA_TARGET));
    if (weakTeams.length > 0) {
      const worst = [...weakTeams].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || b.breached - a.breached)[0];
      out.push({
        id: "team",
        tone: worst.pct != null && worst.pct < 90 ? "crit" : "warn",
        title: "Konsentrasi breach pada tim tertentu",
        detail: "Beberapa tim berada di bawah target SLA periode ini. Perlu pendampingan/redistribusi beban.",
        evidence: `${weakTeams.length} tim di bawah target · terendah: ${worst.team} (${pctText(worst.pct)}, ${worst.breached} breach)`,
        action: "Cek beban tiket, kendala lapangan, dan dukungan koordinator.",
        teamCode: worst.code,
      });
    }

    // unowned area/time signal
    const noOwnerAging = activeItems.filter((i) => !waitingRfo(i) && !i.isPaused && noTeam(i) && ageHours(now, i) >= 1).length;
    if (noOwnerAging > 0) {
      out.push({
        id: "aging-noowner",
        tone: "crit",
        title: "Tiket tanpa tim sudah berjalan > 1 jam",
        detail: "Belum ada owner dan sudah lewat 1 jam sejak open. Risiko telat sangat tinggi.",
        evidence: `${noOwnerAging} tiket`,
        action: "Assign sekarang (prioritas tertinggi).",
        filter: "no_team",
      });
    }

    if (out.length === 0) {
      out.push({
        id: "ok",
        tone: "good",
        title: "Tidak ada sinyal bottleneck utama",
        detail: "Tidak ditemukan tiket overdue/kritis/tanpa owner/tanpa update pada data aktif saat ini.",
        evidence: "Semua indikator risiko aktif dalam batas aman.",
      });
    }

    // keep max 6, highest severity first
    const rank = { crit: 0, warn: 1, info: 2, good: 3 } as const;
    out.sort((a, b) => rank[a.tone] - rank[b.tone]);
    return out.slice(0, 6);
  }, [metrics, d.kTeams, activeItems, d.now]);

  type QueueRow = { id: string; ticket: string; site: string; team: string; reason: string; rem: number; tone: "crit" | "warn" | "info"; rank: number; kind: RiskKey; ageMin: number };
  const queue = useMemo<QueueRow[]>(() => {
    const now = d.now;
    const rows: QueueRow[] = [];
    for (const i of d.items) {
      if (i.isArchived || i.isResolved) continue;
      const rem = signedRemaining(i, now);
      const over = isOverdue(i, now);
      const crit = isCritical(i, now);
      const wait = waitingRfo(i);
      const nt = noTeam(i);
      const nu = !hasUpdate(i);
      const paused = i.isPaused;
      let rank = 99;
      let reason = "";
      let tone: QueueRow["tone"] = "info";
      let kind: RiskKey = "all";
      if (over && !wait) { rank = 0; reason = "Lewat SLA"; tone = "crit"; kind = "overdue"; }
      else if (crit) { rank = 1; reason = "≤1 jam tersisa"; tone = "warn"; kind = "critical"; }
      else if (wait) { rank = 2; reason = "Menunggu RFO"; tone = "warn"; kind = "waiting_rfo"; }
      else if (nt) { rank = 3; reason = "Belum ada tim"; tone = "warn"; kind = "no_team"; }
      else if (nu && !paused) { rank = 4; reason = "Belum ada pembaruan"; tone = "info"; kind = "no_update"; }
      else if (paused) { rank = 5; reason = "Ditahan (hold)"; tone = "info"; kind = "hold"; }
      else continue;
      rows.push({
        id: i.id,
        ticket: i.ticket || "-",
        site: i.title || i.location || "—",
        team: i.tim && i.tim !== "-" ? formatTeamDisplay(i.tim, d.teams) : "Belum ada tim",
        reason,
        rem,
        tone,
        rank,
        kind,
        ageMin: Math.round(ageHours(now, i) * 60),
      });
    }
    rows.sort((a, b) => a.rank - b.rank || a.rem - b.rem);
    return rows;
  }, [d.items, d.now, d.teams]);

  const filteredQueue = useMemo(() => {
    let rows = queue;
    if (riskFilter !== "all") rows = rows.filter((r) => r.kind === riskFilter);
    if (teamFocus !== "all") {
      rows = rows.filter((r) => {
        const it = d.items.find((x) => x.id === r.id);
        if (!it) return false;
        const codes = splitTeamCodes(it.tim).map((c) => c.toLowerCase());
        return codes.includes(teamFocus.toLowerCase());
      });
    }
    return rows.slice(0, 10);
  }, [queue, riskFilter, teamFocus, d.items]);

  const teamRows = useMemo(() => {
    const rows = d.kTeams.slice(0, 8);
    return rows;
  }, [d.kTeams]);

  const nearDeadline = useMemo(() => {
    const now = d.now;
    return d.items
      .filter((i) => !i.isArchived && !i.isResolved && !i.isPaused && i.restoredAt == null)
      .map((i) => ({ i, rem: signedRemaining(i, now) }))
      .filter((x) => x.rem > 0)
      .sort((a, b) => a.rem - b.rem)
      .slice(0, 5);
  }, [d.items, d.now]);

  const remLabel = (remSec: number) => {
    if (remSec < 0) return `Lewat ${formatDurationShort(Math.abs(remSec))}`;
    return `Sisa ${formatDurationShort(remSec)}`;
  };

  if (!d.me) return <div className="page"><Skeleton rows={4} /></div>;
  if (!isSuper) return <div className="page"><div className="empty-state"><div className="empty-title">Mengalihkan…</div></div></div>;

  const pct = d.kAll.pct;
  const pctWidth = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const riskTotal = metrics.overdue + metrics.critical;

  const riskChips: { key: RiskKey; label: string; count: number }[] = [
    { key: "all", label: "Semua risiko", count: queue.length },
    { key: "overdue", label: "Lewat SLA", count: metrics.overdue },
    { key: "critical", label: "Kritis ≤1 jam", count: metrics.critical },
    { key: "no_team", label: "Belum ada tim", count: metrics.noTeamCount },
    { key: "no_update", label: "Belum ada update", count: metrics.noUpdateCount },
    { key: "waiting_rfo", label: "Menunggu RFO", count: metrics.waiting },
    { key: "hold", label: "Ditahan", count: metrics.hold },
  ];

  return (
    <div className="page dash-page">
      <section className="panel dash-head">
        <div className="dash-head-left">
          <h2 className="dash-title">Dashboard SLA</h2>
          <p className="muted">Pemantauan SLA, deteksi bottleneck, dan prioritas tindakan.</p>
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
                <span className="dash-live muted small">Pembaruan otomatis</span>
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
          <p className="dash-summary-focus"><b>Prioritas:</b> {focusAction}</p>
        </div>

        <div className="dash-hero-stats">
          <div className="dash-stat">
            <span className="dash-stat-value mono">{d.kAll.met}<span className="dash-stat-denom">/{totalFinal || 0}</span></span>
            <span className="dash-stat-label">Tiket tepat waktu</span>
            <span className="dash-stat-sub muted">{d.kAll.breached} tiket lewat SLA</span>
          </div>
          <div className="dash-stat">
            <span className={`dash-stat-value mono ${gap > 0 ? "is-warn" : ""}`}>{d.kAll.pct == null ? "–" : gap > 0 ? `+${gap}` : "0"}</span>
            <span className="dash-stat-label">Selisih ke 95%</span>
            <span className="dash-stat-sub muted">{gap > 0 ? "tiket tepat waktu lagi dibutuhkan" : "target tercapai"}</span>
          </div>
          <div className="dash-stat">
            <span className={`dash-stat-value mono ${riskTotal > 0 ? "is-bad" : ""}`}>{riskTotal}</span>
            <span className="dash-stat-label">Tiket berisiko (aktif)</span>
            <span className="dash-stat-sub muted">{d.c.overdue} lewat SLA · {d.c.critical} kritis ≤1 jam</span>
          </div>
          <div className="dash-stat">
            <span className="dash-stat-value mono">{formatDurationShort(d.kAll.mttrSeconds)}</span>
            <span className="dash-stat-label">Rata-rata perbaikan</span>
            <span className="dash-stat-sub muted">MTTR periode ini</span>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">Analisis hambatan</h3>
            <p className="muted small">Berdasarkan data tiket aktif saat ini.</p>
          </div>
        </div>
        <div className="dash-insights">
          {insights.map((ins) => (
            <button
              key={ins.id}
              className={`dash-insight tone-${ins.tone}${ins.filter || ins.teamCode ? " is-clickable" : ""}`}
              onClick={() => {
                if (ins.filter) setRiskFilter(ins.filter);
                if (ins.teamCode) setTeamFocus(ins.teamCode);
              }}
              type="button"
            >
              <div className="dash-insight-top">
                <span className={`dash-insight-badge tone-${ins.tone}`}>{ins.tone === "crit" ? "Kritis" : ins.tone === "warn" ? "Perhatian" : ins.tone === "good" ? "Aman" : "Info"}</span>
                <span className="dash-insight-evidence mono">{ins.evidence}</span>
              </div>
              <div className="dash-insight-title">{ins.title}</div>
              <div className="dash-insight-detail">{ins.detail}</div>
              {ins.action && <div className="dash-insight-action"><b>Aksi:</b> {ins.action}</div>}
            </button>
          ))}
        </div>
      </section>

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <div><h3 className="panel-title">Alur tiket aktif</h3><p className="muted small">Titik penumpukan tiket saat ini.</p></div>
            <span className="muted small">Total {bottlenecks.total} tiket aktif</span>
          </div>
          <div className="dash-funnel">
            {([
              { key: "noTeam", label: "Belum ada tim", v: bottlenecks.stage.noTeam, c: "#f59e0b", f: "no_team" as RiskKey },
              { key: "noUpdate", label: "Belum ada update", v: bottlenecks.stage.noUpdate, c: "#fb7185", f: "no_update" as RiskKey },
              { key: "inProgress", label: "Dikerjakan (aman)", v: bottlenecks.stage.inProgress, c: "var(--brand)", f: "all" as RiskKey },
              { key: "critical", label: "Kritis ≤1 jam", v: bottlenecks.stage.critical, c: "#f59e0b", f: "critical" as RiskKey },
              { key: "overdue", label: "Lewat SLA", v: bottlenecks.stage.overdue, c: "var(--crit)", f: "overdue" as RiskKey },
              { key: "waitingRfo", label: "Menunggu RFO", v: bottlenecks.stage.waitingRfo, c: "#8b5cf6", f: "waiting_rfo" as RiskKey },
              { key: "hold", label: "Ditahan (Hold)", v: bottlenecks.stage.hold, c: "#64748b", f: "hold" as RiskKey },
            ]).map((r) => (
              <button key={r.key} className={`dash-funnel-row ${riskFilter === r.f && r.f !== "all" ? "is-on" : ""}`} onClick={() => setRiskFilter(r.f === "all" ? "all" : r.f)} type="button">
                <span className="dash-funnel-label">{r.label}</span>
                <div className="dash-funnel-track"><div className="dash-funnel-fill" style={{ width: `${(r.v / bottlenecks.max) * 100}%`, background: r.c }} /></div>
                <span className="dash-funnel-val mono">{r.v}</span>
              </button>
            ))}
          </div>
          <div className="dash-legend-foot muted small">Klik baris untuk memfilter daftar prioritas di kanan.</div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><h3 className="panel-title">Prioritas tindakan</h3><p className="muted small">Tiket yang perlu ditindak lebih dulu.</p></div>
            <button className="btn sm ghost" onClick={() => router.push("/tickets")}>Buka tiket <Icon name="chevron" size={14} /></button>
          </div>
          <div className="dash-chips">
            {riskChips.map((c) => (
              <button key={c.key} type="button" className={`dash-chip ${riskFilter === c.key ? "is-on" : ""}`} onClick={() => setRiskFilter(c.key)}>
                <span>{c.label}</span><b className="mono">{c.count}</b>
              </button>
            ))}
          </div>
          {teamFocus !== "all" && (
            <div className="dash-focus-note">
              Fokus tim: <b className="mono">{teamFocus}</b>
              <button className="btn sm ghost" onClick={() => setTeamFocus("all")}>Hapus fokus</button>
            </div>
          )}
          {!d.loaded ? <Skeleton rows={4} /> : filteredQueue.length === 0 ? (
            <div className="empty-state"><div className="empty-title">Tidak ada tiket pada filter ini</div><div className="empty-hint">Coba pilih kategori risiko lain.</div></div>
          ) : (
            <div className="dash-attention">
              {filteredQueue.map((x) => (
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

      <div className="dash-grid">
        <section className="panel">
          <div className="panel-head">
            <div><h3 className="panel-title">Komposisi tiket</h3><p className="muted small">Distribusi status tiket saat ini.</p></div>
          </div>
          <div className="dash-stack" aria-label="Komposisi status tiket">
            {breakdown.map((b) => (
              <div key={b.key} className="dash-stack-seg" style={{ width: `${(b.value / totalBreak) * 100}%`, background: b.color }} title={`${b.label}: ${b.value}`} />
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
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><h3 className="panel-title">Batas waktu terdekat</h3><p className="muted small">Tiket aktif yang paling dekat dengan deadline.</p></div>
          </div>
          {nearDeadline.length === 0 ? (
            <div className="empty-state"><div className="empty-title">Tidak ada tiket aktif mendekati deadline</div></div>
          ) : (
            <div className="dash-deadlines">
              {nearDeadline.map(({ i, rem }) => {
                const pctRem = Math.max(0, Math.min(100, (rem / (Math.max(1, i.slaHours) * 3600)) * 100));
                const danger = rem <= 3600;
                return (
                  <button key={i.id} className="dash-deadline-row" onClick={() => d.setDetailId(i.id)} type="button">
                    <div className="dash-deadline-main">
                      <span className="dash-attn-ticket mono">{i.ticket || "-"}</span>
                      <span className="dash-attn-site">{i.title || i.location || "—"}</span>
                    </div>
                    <div className="dash-deadline-bar">
                      <div className={`dash-deadline-fill ${danger ? "is-bad" : ""}`} style={{ width: `${pctRem}%` }} />
                    </div>
                    <span className={`dash-deadline-rem mono ${danger ? "is-bad" : ""}`}>{remLabel(rem)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><h3 className="panel-title">Performa tim</h3><p className="muted small">Capaian SLA per tim pada periode {d.periodLabel.toLowerCase()}. Klik tim untuk memfokuskan prioritas.</p></div>
          <button className="btn sm ghost" onClick={() => router.push("/teams")}>Lihat semua <Icon name="chevron" size={14} /></button>
        </div>
        {teamRows.length === 0 ? (
          <div className="empty-state"><div className="empty-title">Belum ada data tim</div></div>
        ) : (
          <div className="dash-teams">
            {teamRows.map((t) => {
              const p = t.pct ?? 0;
              const w = Math.max(0, Math.min(100, p));
              const below = t.pct != null && t.pct < SLA_TARGET;
              const active = teamFocus.toLowerCase() === t.code.toLowerCase();
              return (
                <button type="button" className={`dash-team-row is-btn ${active ? "is-on" : ""}`} key={t.code} onClick={() => setTeamFocus(active ? "all" : t.code)}>
                  <span className="dash-team-name"><b>{t.team}</b><small className="muted">{t.code}</small></span>
                  <div className="dash-team-bar-wrap">
                    <div className="dash-team-bar-track">
                      <div className={`dash-team-bar-fill ${below ? "is-bad" : "is-good"}`} style={{ width: `${w}%` }} />
                      <div className="dash-team-bar-target" style={{ left: `${SLA_TARGET}%` }} />
                    </div>
                  </div>
                  <span className={`dash-team-sla mono ${below ? "is-bad" : "is-good"}`}>{pctText(t.pct)}</span>
                  <span className="dash-team-meta muted mono">{t.met} tepat waktu · {t.breached} lewat</span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
