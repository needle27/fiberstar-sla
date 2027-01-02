"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  SLA_TARGET,
  filterByResolvedPeriod,
  formatDurationShort,
  isCritical,
  isOverdue,
  kpiAll,
  kpiPeriodOptions,
  neededForSlaTarget,
  pctText,
  periodBounds,
  periodDateRange,
  repairDurationSec,
  signedRemaining,
  ticketCategoryCounts,
  ticketStatus,
  totalPausedSec,
} from "@/lib/sla";
import { formatTeamDisplay, splitTeamCodes } from "@/lib/teams";
import { parseLog, summarizeBottlenecks } from "@/lib/rfoAnalysis";
import { areaLabel } from "@/lib/areas";
import type { BottleneckTicket } from "@/lib/rfoAnalysis";
import type { Incident, KpiPeriod } from "@/lib/types";
import { useDashboard, useOverlayActions } from "../DashboardContext";
import { Icon, Skeleton } from "../ui";
import "./dashboard-sla.css";

/* ---------- helpers ---------- */

const WIB = 7 * 3600_000;
const nf1 = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("id-ID");

/** Durasi ringkas berbahasa Indonesia, mis. "2j 14m" (menerima detik). */
const dur = formatDurationShort;
/** Konversi milidetik (satuan di rfoAnalysis) ke durasi ringkas. */
const msDur = (ms: number) => dur(Math.max(0, Math.round(ms / 1000)));

const remLabel = (sec: number) => (sec < 0 ? `Over ${dur(Math.abs(sec))}` : `Sisa ${dur(sec)}`);

function teamRankColor(rank: number | null, maxRank: number) {
  if (rank == null) return "#C7D0E0";
  const ratio = maxRank <= 1 ? 0 : Math.min(1, Math.max(0, (rank - 1) / (maxRank - 1)));
  const green = [21, 128, 61];
  const orange = [255, 122, 61];
  const channels = green.map((start, index) => Math.round(start + (orange[index] - start) * ratio));
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

type RiskKey = "all" | "focus" | "overdue" | "critical" | "no_team" | "no_update" | "waiting_rfo" | "hold";
type Tone = "crit" | "warn" | "info" | "good";
type Insight = {
  id: string;
  tone: Tone;
  title: string;
  evidence: string;
  action?: string;
  filter?: RiskKey;
  teamCode?: string;
};

function hasUpdate(i: Incident) {
  return Array.isArray(i.actionItems) && i.actionItems.some((x) => String(x).trim().length > 0);
}
function noTeam(i: Incident) {
  return splitTeamCodes(i.tim).length === 0;
}
function waitingRfo(i: Incident) {
  return !i.isResolved && i.restoredAt != null && !i.isArchived;
}

/* ---------- trend ---------- */

type TrendPoint = { label: string; full: string; pct: number | null; done: number };

function buildTrend(items: Incident[], period: KpiPeriod, now: number): TrendPoint[] {
  const d = new Date(now + WIB);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const todayStart = Date.UTC(y, mo, d.getUTCDate()) - WIB;
  const buckets: { start: number; end: number; label: string; full: string }[] = [];

  if (period === "today") {
    const hours = Math.max(1, Math.ceil((now - todayStart) / 3600000));
    const step = Math.max(1, Math.ceil(hours / 8));
    for (let h = 0; h < hours; h += step) {
      const s = todayStart + h * 3600000;
      buckets.push({ start: s, end: s + step * 3600000, label: `${String(h).padStart(2, "0")}.00`, full: `Hari ini, ${String(h).padStart(2, "0")}.00–${String(Math.min(24, h + step)).padStart(2, "0")}.00 WIB` });
    }
  } else if (/^w[1-5]$/.test(period)) {
    const bounds = periodBounds(period, now);
    const end = Math.min(bounds.end, todayStart + 86400000);
    const days = Math.max(1, Math.round((end - bounds.start) / 86400000));
    for (let k = 0; k < days; k++) {
      const s = bounds.start + k * 86400000;
      const dd = new Date(s + WIB);
      const day = dd.getUTCDate();
      const last = k === days - 1;
      buckets.push({ start: s, end: s + 86400000, label: last ? `${day} ${MONTHS[dd.getUTCMonth()]}` : String(day), full: `${day} ${MONTHS[dd.getUTCMonth()]} ${dd.getUTCFullYear()}` });
    }
  } else if (period === "month") {
    const days = d.getUTCDate();
    const first = todayStart - (days - 1) * 86400000;
    for (let k = 0; k < days; k++) {
      const s = first + k * 86400000;
      const dd = new Date(s + WIB);
      const day = dd.getUTCDate();
      const last = k === days - 1;
      buckets.push({ start: s, end: s + 86400000, label: last ? `${day} ${MONTHS[dd.getUTCMonth()]}` : String(day), full: `${day} ${MONTHS[dd.getUTCMonth()]} ${dd.getUTCFullYear()}` });
    }
  } else {
    for (let k = 6; k >= 0; k--) {
      const s = Date.UTC(y, mo - k, 1) - WIB;
      const e = Date.UTC(y, mo - k + 1, 1) - WIB;
      const dd = new Date(s + WIB);
      buckets.push({ start: s, end: e, label: MONTHS[dd.getUTCMonth()], full: `${MONTHS[dd.getUTCMonth()]} ${dd.getUTCFullYear()}` });
    }
  }

  return buckets.map((b) => {
    const k = kpiAll(items.filter((i) => i.openedAt >= b.start && i.openedAt < b.end), now);
    return { label: b.label, full: b.full, pct: k.pct, done: k.met + k.breached };
  });
}

function SlaTrendChart({ points, target, average }: { points: TrendPoint[]; target: number; average: number | null }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(520);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = w < 220;
  const H = narrow ? 136 : w < 400 ? 180 : 228;
  const L = narrow ? 28 : 42, R = narrow ? 6 : 18, T = narrow ? 12 : 16, B = narrow ? 20 : 30;
  const vals = points.map((p) => p.pct).filter((v): v is number => v != null);
  const minV = Math.min(90, Math.floor(Math.min(...(vals.length ? vals : [90])) / 5) * 5);
  const maxV = 100;
  const X = (i: number) => L + (points.length <= 1 ? (w - L - R) / 2 : (i * (w - L - R)) / (points.length - 1));
  const Y = (v: number) => T + ((maxV - v) / (maxV - minV)) * (H - T - B);
  const avgInRange = average != null && average >= minV && average <= maxV ? average : null;

  const defined = points.map((p, i) => ({ ...p, i })).filter((p) => p.pct != null) as (TrendPoint & { i: number; pct: number })[];
  let line = "";
  defined.forEach((p, k) => {
    if (k === 0) { line = `M${X(p.i)} ${Y(p.pct)}`; return; }
    const prev = defined[k - 1];
    const mid = (X(prev.i) + X(p.i)) / 2;
    line += ` C${mid} ${Y(prev.pct)} ${mid} ${Y(p.pct)} ${X(p.i)} ${Y(p.pct)}`;
  });
  const area = defined.length > 1 ? `${line} L${X(defined[defined.length - 1].i)} ${H - B} L${X(defined[0].i)} ${H - B} Z` : "";
  const ticks = [minV, ...(minV < target ? [target] : []), maxV].filter((v, i, a) => a.indexOf(v) === i);
  const lastIdx = defined.length ? defined[defined.length - 1].i : -1;
  const labelEvery = Math.max(1, Math.ceil(points.length / (narrow ? 3 : w < 400 ? 6 : 8)));
  const hp = hover != null ? points[hover] : null;
  const tipHalf = narrow ? 72 : 90;

  return (
    <div
      className="tj-chart"
      ref={wrapRef}
      tabIndex={0}
      role="group"
      aria-label={`Tren capaian SLA, ${defined.length} titik data, target ${target}%. Gunakan panah kiri dan kanan untuk memilih titik.`}
      onFocus={() => { if (hover == null && lastIdx >= 0) setHover(lastIdx); }}
      onBlur={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const cur = hover ?? lastIdx;
        const step = e.key === "ArrowLeft" ? -1 : 1;
        setHover(Math.max(0, Math.min(points.length - 1, cur + step)));
      }}
    >
      <p className="sr-only" aria-live="polite">{hp ? `${hp.full}: capaian ${pctText(hp.pct)}, target ${target}%, ${nf0.format(hp.done)} tiket selesai` : ""}</p>
      <svg width={w} height={H} aria-hidden="true">
        <defs>
          <linearGradient id="tjArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#F2541B" stopOpacity=".22" />
            <stop offset="1" stopColor="#F2541B" stopOpacity="0" />
          </linearGradient>
        </defs>
        {points.map((_, i) => <line key={`v${i}`} x1={X(i)} x2={X(i)} y1={T} y2={H - B} className="tj-grid-v" />)}
        {ticks.map((v) => (
          <g key={`t${v}`}>
            <line x1={L} x2={w - R} y1={Y(v)} y2={Y(v)} className={v === target ? "tj-grid-target" : "tj-grid-h"} />
            <text x={0} y={Y(v) + 4} className="tj-axis">{v}%</text>
          </g>
        ))}
        {avgInRange != null && (
          <g>
            <line x1={L} x2={w - R} y1={Y(avgInRange)} y2={Y(avgInRange)} className="tj-grid-avg" />
            {!narrow && <text x={w - R} y={Y(avgInRange) - 6} textAnchor="end" className="tj-axis tj-axis-avg">Rata-rata {pctText(avgInRange)}</text>}
          </g>
        )}
        {area && <path d={area} fill="url(#tjArea)" className="tj-area" />}
        {line && <path d={line} className="tj-line" pathLength={1} />}
        {defined.map((p) => (
          <g key={`p${p.i}`}>
            {p.i === lastIdx && <circle cx={X(p.i)} cy={Y(p.pct)} r={narrow ? 9 : 14} className="tj-pulse" />}
            <circle cx={X(p.i)} cy={Y(p.pct)} r={p.i === lastIdx ? (narrow ? 4.5 : 6) : hover === p.i ? (narrow ? 4.5 : 6) : (narrow ? 3 : 4)} className={p.i === lastIdx ? "tj-dot-last" : "tj-dot"} />
          </g>
        ))}
        {points.map((p, i) => (i % labelEvery === 0 || i === points.length - 1) && (
          <text key={`x${i}`} x={X(i)} y={H - 8} textAnchor="middle" className="tj-axis">{p.label}</text>
        ))}
        {hover != null && <line x1={X(hover)} x2={X(hover)} y1={T} y2={H - B} className="tj-cross" />}
        {points.map((_, i) => (
          <rect key={`h${i}`} x={X(i) - (w - L - R) / Math.max(1, points.length - 1) / 2} y={0} width={(w - L - R) / Math.max(1, points.length - 1)} height={H}
            fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(hover === i ? null : i)} />
        ))}
      </svg>
      <span className="tj-target-tag" style={{ top: Y(target) - 11 }}>Target {target}%</span>
      {hp && hover != null && (
        <div className="tj-tooltip" style={{ left: Math.min(Math.max(X(hover), tipHalf), Math.max(tipHalf, w - tipHalf)), top: Math.max(0, (hp.pct != null ? Y(hp.pct) : H / 2) - (narrow ? 92 : 112)) }}>
          <b>{hp.full}</b>
          <span><i>Capaian SLA</i>{pctText(hp.pct)}</span>
          <span><i>Target</i>{target}%</span>
          {hp.pct != null && <span><i>Selisih</i>{hp.pct >= target ? "+" : "−"}{nf1.format(Math.abs(hp.pct - target))} poin</span>}
          <span><i>Tiket selesai</i>{nf0.format(hp.done)}</span>
        </div>
      )}
    </div>
  );
}

function useCountUp(value: number | null, ms = 900) {
  const [v, setV] = useState(value ?? 0);
  const from = useRef(0);
  useEffect(() => {
    if (value == null) return;
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setV(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      setV(a + (value - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return value == null ? null : v;
}

const UPDATE_WINDOW_MS = 60 * 60_000; // Belum ada update baru setelah 1 jam tanpa log.

const WAVE = Array.from({ length: 23 }, (_, j) => Math.round(4 + (1 + Math.sin(j * 1.05)) * 14 * Math.sin((Math.PI * j) / 23)));

type BottleneckTicketView = BottleneckTicket & {
  area: string;
  pic: string;
  link: string;
};

function BottleneckRow({
  label,
  count,
  duration,
  longest = false,
  percent,
  tickets,
  onOpen,
}: {
  label: string;
  count: number;
  duration?: string | null;
  longest?: boolean;
  percent?: number;
  tickets: BottleneckTicketView[];
  onOpen: (id: string) => void;
}) {
  const isStage = duration !== undefined;
  return (
    <li className="dash-bn-item">
      <details className="dash-bn-details">
        <summary className="dash-bn-trigger">
          <span className="dash-bn-name">
            {label}
            {isStage && count > 1 && <small className="dash-bn-caption">rata-rata</small>}
          </span>
          <span className="dash-bn-values">
            {isStage ? (
              <b className={`mono dash-bn-duration${longest ? " is-longest" : ""}`}>{duration ?? "—"}</b>
            ) : (
              <b className="mono dash-bn-pct">{percent != null ? `${nf0.format(percent)}%` : "—"}</b>
            )}
            <span className="mono dash-bn-count">{nf0.format(count)} tiket</span>
            <span className="dash-bn-chevron" aria-hidden="true"><Icon name="chevron" size={14} /></span>
          </span>
        </summary>
        <div className="dash-bn-panel">
          <ul className="dash-bn-ticket-list">
            {tickets.map((ticket) => {
              const customer = ticket.title || ticket.pic || ticket.location || "—";
              const who = ticket.pic && ticket.pic !== "-" && ticket.pic !== customer ? ` · ${ticket.pic}` : "";
              const link = ticket.link && ticket.link !== ticket.ticket ? ` · ${ticket.link}` : "";
              const place = [
                ticket.area,
                ticket.location && ticket.location !== ticket.title ? ticket.location : "",
              ].filter(Boolean).join(" · ");
              const td = ticket.bottleneck && Number.isFinite(ticket.bottleneck.ms) && ticket.bottleneck.ms > 0
                ? msDur(ticket.bottleneck.ms)
                : "—";
              return (
                <li key={ticket.id}>
                  <button type="button" className="dash-bn-ticket" onClick={() => onOpen(ticket.id)}>
                    <span className="dash-bn-ticket-top">
                      <b className="mono">{ticket.ticket || "Tanpa nomor tiket"}</b>
                      <span className="mono dash-bn-ticket-dur">{td}</span>
                    </span>
                    <span className="dash-bn-ticket-meta">{customer}{who}{link}{place ? ` · ${place}` : ""}</span>
                    {ticket.detail && <small className="dash-bn-ticket-detail">{ticket.detail}</small>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </details>
      {!isStage && (
        <span className="dash-bn-bar" aria-hidden="true">
          <i style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }} />
        </span>
      )}
    </li>
  );
}

/* ---------- page ---------- */

export function DashboardPage() {
  const d = useDashboard();
  const overlay = useOverlayActions();
  const router = useRouter();
  const canViewDashboard = d.me?.role === "SUPER_ADMIN" || d.me?.role === "LEADER_AREA" || d.me?.role === "PIC_AREA";
  const [riskFilter, setRiskFilter] = useState<RiskKey>("all");
  const [teamFocus, setTeamFocus] = useState<string>("all");
  const [selectedTeamCode, setSelectedTeamCode] = useState<string>("all");
  const queueRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (d.me && !canViewDashboard) router.replace("/tickets");
  }, [d.me, canViewDashboard, router]);

  const gap = useMemo(() => neededForSlaTarget(d.kAll.met, d.kAll.breached), [d.kAll.met, d.kAll.breached]);
  const activeItems = useMemo(() => d.items.filter((i) => !i.isArchived && !i.isResolved), [d.items]);

  const metrics = useMemo(() => {
    const now = d.now;
    let noTeamCount = 0, noUpdateCount = 0, waiting = 0, holdLong = 0, critical = 0, overdue = 0, hold = 0;
    let oldestOverdue: { ticket: string; rem: number } | null = null;
    let oldestWaiting: { ticket: string; hours: number } | null = null;
    const reasonMap = new Map<string, number>();
    for (const i of activeItems) {
      const rem = signedRemaining(i, now);
      const wait = waitingRfo(i);
      if (isOverdue(i, now) && !wait) {
        overdue++;
        if (!oldestOverdue || rem < oldestOverdue.rem) oldestOverdue = { ticket: i.ticket || "-", rem };
      }
      if (isCritical(i, now)) critical++;
      if (wait) {
        waiting++;
        const hrs = i.restoredAt ? Math.max(0, (now - i.restoredAt) / 3600000) : 0;
        if (!oldestWaiting || hrs > oldestWaiting.hours) oldestWaiting = { ticket: i.ticket || "-", hours: hrs };
      }
      if (i.isPaused) {
        hold++;
        if (totalPausedSec(i, now) >= 3600) holdLong++;
        const reason = (i.holdReason || "").trim().toLowerCase();
        if (reason) reasonMap.set(reason, (reasonMap.get(reason) || 0) + 1);
      }
      if (noTeam(i) && !wait) noTeamCount++;
      if (!hasUpdate(i) && !i.isPaused && !wait) noUpdateCount++;
    }
    const topReason = [...reasonMap.entries()].sort((a, b) => b[1] - a[1])[0];
    return { noTeamCount, noUpdateCount, waiting, holdLong, critical, overdue, hold, oldestOverdue, oldestWaiting, topReason };
  }, [activeItems, d.now]);

  type QueueRow = { id: string; ticket: string; site: string; team: string; codes: string[]; reason: string; kendala: string; rem: number; tone: Tone; rank: number; kind: RiskKey; noTeam: boolean; isHold: boolean };
  const queue = useMemo<QueueRow[]>(() => {
    const now = d.now;
    const rows: QueueRow[] = [];
    for (const i of activeItems) {
      const rem = signedRemaining(i, now);
      const wait = waitingRfo(i);
      const nt = noTeam(i);
      let rank = 99, reason = "", tone: Tone = "info", kind: RiskKey = "all";
      if (isOverdue(i, now) && !wait) { rank = 0; reason = "Over SLA"; tone = "crit"; kind = "overdue"; }
      else if (isCritical(i, now)) { rank = 1; reason = hasUpdate(i) ? "≤1 jam tersisa" : "Belum ada update"; tone = "warn"; kind = "critical"; }
      else if (wait) { rank = 2; reason = "Waiting RFO"; tone = "warn"; kind = "waiting_rfo"; }
      else if (nt) { rank = 3; reason = "Tetapkan tim/PIC"; tone = "warn"; kind = "no_team"; }
      else if (!hasUpdate(i) && !i.isPaused) { rank = 4; reason = "Belum ada update"; tone = "info"; kind = "no_update"; }
      else if (i.isPaused) { rank = 5; reason = i.holdReason ? `Hold: ${i.holdReason}` : "Ditahan (hold)"; tone = "info"; kind = "hold"; }
      else continue;
      const entries = parseLog(i);
      const updated = entries.some((e) => now - e.at <= UPDATE_WINDOW_MS);
      const lastMsg = entries.length ? entries[entries.length - 1].msg : "";
      const kendala = i.isPaused
        ? i.holdReason ? `Hold: ${i.holdReason}` : "Ditahan (hold)"
        : wait ? "Waiting RFO"
        : nt ? "Tetapkan tim/PIC"
        : !updated ? "Need update status terbaru"
        : lastMsg || "Tidak ada keterangan kendala";
      rows.push({
        id: i.id,
        ticket: i.ticket || "-",
        site: i.title || i.location || "—",
        team: nt ? "Belum ada tim" : formatTeamDisplay(i.tim, d.teamMap),
        codes: splitTeamCodes(i.tim).map((c) => c.toLowerCase()),
        reason, kendala, rem, tone, rank, kind, noTeam: nt, isHold: i.isPaused,
      });
    }
    rows.sort((a, b) => a.rank - b.rank || a.rem - b.rem);
    return rows;
  }, [activeItems, d.now, d.teamMap]);

  /** Tiket yang direkomendasikan untuk segera ditangani. */
  const focusRows = useMemo(() => queue.filter((r) => r.rank <= 1 || (r.noTeam && r.rank <= 3)).slice(0, 5), [queue]);
  const focusIds = useMemo(() => new Set(focusRows.map((r) => r.id)), [focusRows]);

  const ai = useMemo(() => {
    const n = focusRows.length;
    if (n > 0) {
      const over = focusRows.filter((r) => r.kind === "overdue").length;
      const parts: string[] = [];
      if (over) parts.push(`${over === 1 ? "Satu" : over === 2 ? "Dua" : nf0.format(over)} tiket berstatus Over SLA.`);
      const next = focusRows.find((r) => r.kind !== "overdue");
      if (next) parts.push(`${next.ticket} di ${next.site} ${remLabel(next.rem).toLowerCase()}${next.noTeam ? " dan belum memiliki PIC" : ""}.`);
      else if (metrics.oldestOverdue) parts.push(`Terlama: ${metrics.oldestOverdue.ticket} berstatus Over SLA selama ${dur(Math.abs(metrics.oldestOverdue.rem))}.`);
      return { tone: "crit" as Tone, title: `${n} tiket perlu segera ditangani`, desc: parts.join(" "), cta: "Lihat tiket prioritas" };
    }
    if (d.kAll.pct != null && d.kAll.pct < SLA_TARGET) {
      const worst = [...d.kTeams].filter((t) => t.pct != null).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101))[0];
      return { tone: "warn" as Tone, title: `SLA masih ${nf1.format(SLA_TARGET - d.kAll.pct)} poin di bawah target`, desc: `Perlu +${gap} tiket selesai tepat waktu tanpa Over SLA baru.${worst ? ` Capaian terendah ada di ${worst.team} (${pctText(worst.pct)}).` : ""}`, cta: "Lihat semua tiket" };
    }
    return { tone: "good" as Tone, title: "Seluruh tiket prioritas terkendali", desc: "Tidak ada tiket berstatus Over SLA atau mendekati batas waktu dalam satu jam ke depan.", cta: "Lihat semua tiket" };
  }, [focusRows, metrics.oldestOverdue, d.kAll.pct, d.kTeams, gap]);

  const insights = useMemo<Insight[]>(() => {
    const m = metrics;
    const out: Insight[] = [];
    if (m.overdue) out.push({ id: "overdue", tone: "crit", title: "Over SLA", evidence: `${m.overdue} tiket${m.oldestOverdue ? ` · terparah ${m.oldestOverdue.ticket}` : ""}`, action: "Minta kendala dan ETA, lalu eskalasi ke koordinator.", filter: "overdue" });
    if (m.critical) out.push({ id: "critical", tone: "warn", title: "Mendekati deadline", evidence: `${m.critical} tiket ≤1 jam`, action: "Pastikan tim on-site dan progres jelas.", filter: "critical" });
    if (m.noTeamCount) out.push({ id: "noteam", tone: "warn", title: "Belum ada tim/PIC", evidence: `${m.noTeamCount} tiket tanpa penanggung jawab`, action: "Tetapkan tim/PIC segera.", filter: "no_team" });
    if (m.noUpdateCount) out.push({ id: "noupdate", tone: "warn", title: "Belum ada update", evidence: `${m.noUpdateCount} tiket tanpa progres`, action: "Minta update progres pertama.", filter: "no_update" });
    if (m.waiting) out.push({ id: "waiting", tone: "info", title: "Waiting RFO", evidence: `${m.waiting} tiket${m.oldestWaiting ? ` · terlama ${dur(Math.round(m.oldestWaiting.hours * 3600))}` : ""}`, action: "Lengkapi RFO dan tutup tiket.", filter: "waiting_rfo" });
    if (m.hold) out.push({ id: "hold", tone: "info", title: "Hold", evidence: `${m.hold} tiket${m.holdLong ? ` · ${m.holdLong} ≥1 jam` : ""}${m.topReason ? ` · ${m.topReason[0]}` : ""}`, action: "Tinjau alasan hold dan lanjutkan.", filter: "hold" });
    const weak = d.kTeams.filter((t) => t.code !== "Unassigned" && (t.breached > 0 || (t.pct != null && t.pct < SLA_TARGET)));
    if (weak.length) {
      const worst = [...weak].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || b.breached - a.breached)[0];
      out.push({ id: "team", tone: worst.pct != null && worst.pct < 90 ? "crit" : "warn", title: "Tim perlu dukungan", evidence: `${worst.team} · ${pctText(worst.pct)} · ${worst.breached} over SLA`, action: "Cek beban dan kendala lapangan.", teamCode: worst.code });
    }
    const rank = { crit: 0, warn: 1, info: 2, good: 3 } as const;
    return out.sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, 6);
  }, [metrics, d.kTeams]);

  const filteredQueue = useMemo(() => {
    let rows = queue;
    if (riskFilter === "focus") rows = rows.filter((r) => focusIds.has(r.id));
    else if (riskFilter === "hold") rows = rows.filter((r) => r.isHold);
    else if (riskFilter !== "all") rows = rows.filter((r) => r.kind === riskFilter);
    if (teamFocus !== "all") rows = rows.filter((r) => r.codes.includes(teamFocus.toLowerCase()));
    return rows.slice(0, 10);
  }, [queue, riskFilter, teamFocus, focusIds]);

  const selectedTeam = useMemo(
    () => d.teams.find((team) => team.code.toLowerCase() === selectedTeamCode.toLowerCase()),
    [d.teams, selectedTeamCode],
  );
  const selectedTeamTickets = useMemo(() => {
    if (selectedTeamCode === "all") return [];
    return d.periodItems
      .filter((ticket) => splitTeamCodes(ticket.tim).some((code) => code.toLowerCase() === selectedTeamCode.toLowerCase()))
      .sort((a, b) => b.openedAt - a.openedAt);
  }, [d.periodItems, selectedTeamCode]);

  const trend = useMemo(() => buildTrend(d.periodItems, d.period, d.now), [d.periodItems, d.period, d.now]);
  const riskSpark = useMemo(() => {
    // Single-pass bucketing O(N) untuk grafik mini kartu risiko 7 hari terakhir.
    const day = 86_400_000;
    const dd = new Date(d.now + WIB);
    const today = Date.UTC(dd.getUTCFullYear(), dd.getUTCMonth(), dd.getUTCDate()) - WIB;
    const firstDayStart = today - 6 * day;
    const overdue = [0, 0, 0, 0, 0, 0, 0];
    const critical = [0, 0, 0, 0, 0, 0, 0];
    const rfo = [0, 0, 0, 0, 0, 0, 0];
    const hold = [0, 0, 0, 0, 0, 0, 0];
    const mttrSum = [0, 0, 0, 0, 0, 0, 0];
    const mttrCnt = [0, 0, 0, 0, 0, 0, 0];
    for (const i of d.items) {
      const openIdx = Math.floor((i.openedAt - firstDayStart) / day);
      if (openIdx >= 0 && openIdx < 7) {
        if (signedRemaining(i, d.now) < 0) overdue[openIdx]++;
        if (!i.isResolved && isCritical(i, d.now)) critical[openIdx]++;
        if (i.restoredAt != null) rfo[openIdx]++;
        if (totalPausedSec(i, d.now) > 0) hold[openIdx]++;
      }
      if (i.isResolved && i.resolvedAt != null) {
        const resIdx = Math.floor((i.resolvedAt - firstDayStart) / day);
        if (resIdx >= 0 && resIdx < 7) {
          const sec = repairDurationSec(i);
          if (sec != null) {
            mttrSum[resIdx] += sec;
            mttrCnt[resIdx]++;
          }
        }
      }
    }
    return {
      overdue,
      critical,
      rfo,
      hold,
      mttr: mttrSum.map((sum, k) => (mttrCnt[k] ? Math.round(sum / mttrCnt[k] / 60) : 0)),
    };
  }, [d.items, d.now]);

  const pctAnim = useCountUp(d.kAll.pct);
  const categoryTotals = useMemo(() => ticketCategoryCounts(d.periodItems), [d.periodItems]);
  const bottleneck = useMemo(
    () => summarizeBottlenecks(filterByResolvedPeriod(d.items.filter((i) => i.isResolved && !i.isArchived), d.period, d.now)),
    [d.items, d.period, d.now],
  );
  // Turunan tampilan saja: melengkapi field identitas dari sumber data yang sama,
  // tanpa mengubah perhitungan bottleneck atau filter periode.
  const bottleneckView = useMemo(() => {
    const byId = new Map(d.items.map((i) => [i.id, i]));
    const enrich = (t: BottleneckTicket): BottleneckTicketView => {
      const item = byId.get(t.id);
      return {
        ...t,
        area: item?.areaId?.toUpperCase() ?? "",
        pic: item?.pic && item.pic !== "-" ? item.pic : "",
        link: item?.secondaryTicket ?? "",
      };
    };
    return {
      ...bottleneck,
      stages: bottleneck.byStage
        .map((s) => ({
          ...s,
          avgMs: s.count > 0 && Number.isFinite(s.totalMs) && s.totalMs > 0 ? s.totalMs / s.count : null,
          tickets: s.tickets.map(enrich),
        }))
        .sort((a, b) => (b.avgMs ?? -1) - (a.avgMs ?? -1)),
      categories: bottleneck.byCategory.map((c) => ({ ...c, tickets: c.tickets.map(enrich) })),
    };
  }, [bottleneck, d.items]);
  const goQueue = (f: RiskKey, team = "all") => {
    setRiskFilter(f);
    setTeamFocus(team);
    queueRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const openTickets = (category: "all" | "BB/FB" | "LMS") => {
    const range = periodDateRange(d.period, d.now);
    const params = new URLSearchParams();
    if (range.from) params.set("from", range.from);
    if (range.to) params.set("to", range.to);
    if (category !== "all") params.set("category", category);
    const qs = params.toString();
    router.push(qs ? `/tickets?${qs}` : "/tickets");
  };

  if (!d.me) return <div className="page"><Skeleton rows={4} /></div>;
  if (!canViewDashboard) return <div className="page"><div className="empty-state"><div className="empty-title">Mengalihkan…</div></div></div>;

  const pct = d.kAll.pct;
  const delta = pct == null ? null : pct - SLA_TARGET;
  const totalFinal = d.kAll.met + d.kAll.breached;
  const teamRows = d.kTeams.filter((t) => t.code !== "Unassigned").slice(0, 6);
  const maxTeamRank = Math.max(1, ...teamRows.map((team) => team.rank ?? 0));
  const onTarget = teamRows.filter((t) => t.pct != null && t.pct >= SLA_TARGET).length;
  const scopeLabel = areaLabel(d.me?.areaIds ?? [], d.areas);
  const updated = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(d.now));

  const risks = [
    { key: "overdue" as RiskKey, label: "Over SLA", value: nf0.format(metrics.overdue), icon: "M12 3L22 21H2ZM12 9V14M12 17V17.2", c: "#F34763", b: "#FFE7EC", spark: riskSpark.overdue },
    { key: "critical" as RiskKey, label: "Kritis ≤ 1 jam", value: nf0.format(metrics.critical), icon: "M9 2H15M12 2V5M20.5 13.5A8.5 8.5 0 1 1 3.5 13.5A8.5 8.5 0 1 1 20.5 13.5M12 9V14L15 16", c: "#EA870F", b: "#FFF0D6", spark: riskSpark.critical },
    { key: "waiting_rfo" as RiskKey, label: "Waiting RFO", value: nf0.format(metrics.waiting), icon: "M5 2H15L20 7V22H5ZM14 2V8H20M9 12H16M9 16H14", c: "#8053E9", b: "#F0E9FF", spark: riskSpark.rfo },
    { key: "all" as RiskKey, label: "MTTR", value: dur(d.kAll.mttrSeconds), icon: "M3 12A9 9 0 1 0 6 5L3 8M3 3V8H8M12 7V12L16 14", c: "#009D89", b: "#D6FAF1", spark: riskSpark.mttr },
  ];

  const chips: { key: RiskKey; label: string; count: number }[] = [
    { key: "all", label: "Semua", count: queue.length },
    { key: "focus", label: "Paling mendesak", count: focusRows.length },
    { key: "overdue", label: "Over SLA", count: metrics.overdue },
    { key: "critical", label: "Kritis", count: metrics.critical },
    { key: "no_team", label: "Belum ada tim", count: metrics.noTeamCount },
    { key: "waiting_rfo", label: "Waiting RFO", count: metrics.waiting },
    { key: "hold", label: "Hold", count: metrics.hold },
  ];

  return (
    <div className="page tj-dash">
      <header className="tj-head">
        <div>
          <p className="tj-sub">{scopeLabel} · Diperbarui {updated} WIB</p>
        </div>
        <div className="tj-head-actions">
          <select
            className="compact-select tj-period-select"
            aria-label="Periode"
            value={d.period}
            onChange={(e) => d.setPeriod(e.target.value as KpiPeriod)}
          >
            {kpiPeriodOptions(d.now).map((p) => (
              <option key={p.key} value={p.key}>{p.label}</option>
            ))}
          </select>
          <button className="tj-icon-btn" onClick={() => void d.pull()} aria-label="Perbarui data" title="Perbarui data"><Icon name="refresh" size={17} /></button>
        </div>
      </header>

      <section className="tj-total-row" aria-label="Total tiket periode">
        <button type="button" className="tj-card tj-total-main" onClick={() => openTickets("all")} title={`Lihat semua tiket ${d.periodLabel.toLowerCase()}`}>
          <span>Total tiket · {d.periodLabel}</span>
          <b>{nf0.format(d.kAll.total)}</b>
          <small>Klik untuk melihat semua tiket pada periode ini</small>
        </button>
        <button type="button" className="tj-card tj-total-cat" onClick={() => openTickets("BB/FB")} title={`Lihat tiket BB/FB ${d.periodLabel.toLowerCase()}`}>
          <span>BB/FB</span>
          <b>{nf0.format(categoryTotals["BB/FB"])}</b>
          <small>Tiket INC</small>
        </button>
        <button type="button" className="tj-card tj-total-cat" onClick={() => openTickets("LMS")} title={`Lihat tiket LMS ${d.periodLabel.toLowerCase()}`}>
          <span>LMS</span>
          <b>{nf0.format(categoryTotals.LMS)}</b>
          <small>Tiket TT</small>
        </button>
      </section>

      <section className="tj-row tj-hero-row">
        <article className="tj-card tj-hero" aria-label="Capaian SLA">
          <div className="tj-hero-stats">
            <div className="tj-hero-label">
              <svg width="22" height="20" viewBox="0 0 23 20" aria-hidden="true"><path d="M1 11H6L10 2L14 18L17 11H22" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round" /></svg>
              Capaian SLA
            </div>
            <div className="tj-hero-value">
              <span className="tj-big">{pctText(pctAnim)}</span>
              {delta != null && (
                <span className={`tj-gap ${delta > 0 ? "is-up" : delta < 0 ? "is-down" : "is-flat"}`}>
                  {delta > 0 ? "↗" : delta < 0 ? "↘" : ""} {delta === 0 ? "Sesuai target" : `${nf1.format(Math.abs(delta))} poin`}
                </span>
              )}
            </div>
            <p className="tj-hero-meta">Target {SLA_TARGET}% · {nf0.format(totalFinal)} tiket selesai{gap > 0 ? ` · perlu +${gap} tepat waktu` : ""}</p>
            <div className="tj-dist">
              <div><span><i style={{ background: "#12A150" }} />Tepat waktu</span><b>{nf0.format(d.kAll.met)}</b></div>
              <div><span><i style={{ background: "#F34763" }} />Over SLA</span><b>{nf0.format(d.kAll.breached)}</b></div>
            </div>
          </div>
          {pct == null && totalFinal === 0 ? (
            <div className="tj-chart-empty">Belum ada tiket selesai pada periode ini</div>
          ) : (
            <SlaTrendChart points={trend} target={SLA_TARGET} average={pct} />
          )}
        </article>

        <article className={`tj-card tj-ai tone-${ai.tone}`} aria-label="Analisis">
          <div className="tj-ai-head">
            <span className="tj-ai-badge" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 22 22"><path d="M9 2Q10 10 18 11Q10 12 9 21Q8 12 0 11Q8 10 9 2M18 0Q18 4 22 4Q18 5 18 9Q17 5 14 4Q17 4 18 0" fill="white" /></svg>
            </span>
            <span className="tj-ai-name">Analisis</span>
            <span className="tj-wave" aria-hidden="true">
              {WAVE.map((h, j) => <i key={j} style={{ height: h, opacity: 0.3 + 0.6 * Math.sin((j * Math.PI) / 23), animationDelay: `${j * 60}ms` }} />)}
            </span>
          </div>
          <div className="tj-ai-body">
            <h3>{ai.title}</h3>
            <p>{ai.desc}</p>
          </div>
          <button className="tj-ai-cta" onClick={() => (focusRows.length ? goQueue("focus") : router.push("/tickets"))}>
            {ai.cta}
            <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true"><path d="M1 8H16M10 2L16 8L10 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
          </button>
        </article>
      </section>

      <section className="tj-risk-section" aria-label="Ringkasan risiko aktif">
        <div className="tj-section-head">
          <h3>Ringkasan operasional</h3>
          <span>Kondisi tiket dan SLA</span>
        </div>
        <div className="tj-risks">
          {risks.map((r) => {
            const max = Math.max(1, ...r.spark);
            const Tag = r.key === "all" ? "article" : "button";
            return (
              <Tag key={r.label} className="tj-card tj-risk" onClick={r.key === "all" ? undefined : () => goQueue(r.key)}>
                <span className="tj-risk-top">
                  <span className="tj-risk-icon" style={{ background: r.b }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d={r.icon} stroke={r.c} strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </span>
                  {r.label}
                </span>
                <span className="tj-risk-line">
                  <b>{r.value}</b>
                  <span className="tj-spark" aria-hidden="true">
                    {r.spark.map((v, j) => <i key={j} style={{ height: `${12 + (88 * v) / max}%`, background: r.c, opacity: j === 6 ? 1 : 0.25 + 0.055 * j }} />)}
                  </span>
                </span>
              </Tag>
            );
          })}
        </div>
      </section>

      {insights.length > 0 && (
        <section className="tj-signals" aria-label="Perlu perhatian">
          <div className="tj-signals-head">
            <h3>Perlu perhatian</h3>
            <span>{insights.length} temuan</span>
          </div>
          <div className="tj-signals-list">
            {insights.map((ins) => (
              <button key={ins.id} className={`tj-signal tone-${ins.tone}`} onClick={() => goQueue(ins.filter ?? "all", ins.teamCode ?? "all")} title={ins.action} aria-label={`${ins.title}: ${ins.evidence}. ${ins.action ?? "Lihat tiket terkait"}`}>
                <i aria-hidden="true" />
                <span className="tj-signal-copy">
                  <b>{ins.title}</b>
                  <small>{ins.evidence}</small>
                </span>
                <Icon name="chevron" size={15} />
              </button>
            ))}
          </div>
        </section>
      )}

      {d.loaded && (
        <section className="tj-card dash-bn" aria-label="Analisis bottleneck tiket selesai">
          <div className="dash-bn-head">
            <div className="dash-bn-title">
              <h3>Analisis bottleneck</h3>
              <small>Hambatan penanganan tiket yang telah selesai.</small>
            </div>
            <span className="dash-bn-summary mono">{nf0.format(bottleneckView.count)} tiket selesai · {nf0.format(bottleneckView.overSla)} Over SLA</span>
          </div>
          {bottleneckView.count === 0 ? (
            <p className="dash-bn-empty">Belum ada tiket selesai pada periode ini.</p>
          ) : (
            <div className="dash-bn-grid">
              <section className="dash-bn-group" aria-label="Tahap terlama">
                <h4>Tahap terlama</h4>
                {bottleneckView.stages.length > 0 ? (
                  <ul className="dash-bn-list">
                    {bottleneckView.stages.map((s, idx) => (
                      <BottleneckRow
                        key={s.key}
                        label={s.label}
                        count={s.count}
                        duration={s.avgMs != null ? msDur(s.avgMs) : null}
                        longest={idx === 0 && s.avgMs != null}
                        tickets={s.tickets}
                        onOpen={overlay.setDetailId}
                      />
                    ))}
                  </ul>
                ) : <p className="dash-bn-empty">Durasi tahap belum dapat dianalisis.</p>}
              </section>
              <section className="dash-bn-group" aria-label="Penyebab hambatan">
                <h4>Penyebab hambatan</h4>
                {bottleneckView.categories.length > 0 ? (
                  <ul className="dash-bn-list">
                    {bottleneckView.categories.map((c) => (
                      <BottleneckRow
                        key={c.category}
                        label={c.category}
                        count={c.count}
                        percent={bottleneckView.count > 0 ? Math.round((c.count / bottleneckView.count) * 100) : 0}
                        tickets={c.tickets}
                        onOpen={overlay.setDetailId}
                      />
                    ))}
                  </ul>
                ) : <p className="dash-bn-empty">Belum ada kategori penyebab terdeteksi dari log.</p>}
                <small className="dash-bn-note">Satu tiket dapat masuk ke beberapa kategori, sehingga total persentase dapat melebihi 100%.</small>
              </section>
            </div>
          )}
        </section>
      )}

      <section className="tj-row tj-bottom-row">
        <article className="tj-card tj-queue" ref={queueRef} aria-label="Prioritas tiket">
          <div className="tj-queue-head">
            <h3>{riskFilter === "focus" ? `Tiket paling mendesak · ${focusRows.length}` : teamFocus !== "all" ? `Prioritas tiket · ${teamFocus}` : "Prioritas tiket"}</h3>
            <div className="tj-chips">
              {chips.filter((c) => c.key === "all" || c.key === "focus" || c.count > 0).map((c) => (
                <button key={c.key} className={riskFilter === c.key ? "is-on" : ""} onClick={() => setRiskFilter(c.key)}>{c.label}<b>{c.count}</b></button>
              ))}
            </div>
          </div>
          {(teamFocus !== "all" || riskFilter !== "all") && (
            <div className="tj-focus-note">
              Filter aktif{teamFocus !== "all" ? ` · tim ${teamFocus}` : ""}
              <button onClick={() => { setRiskFilter("all"); setTeamFocus("all"); }}>Hapus filter</button>
            </div>
          )}
          <div className="tj-cols" aria-hidden="true"><span>Tiket &amp; lokasi</span><span>Tim</span><span>Kendala</span><span>Waktu SLA</span></div>
          {!d.loaded ? <Skeleton rows={4} /> : filteredQueue.length === 0 ? (
            <div className="tj-empty">Tidak ada tiket prioritas untuk filter ini.</div>
          ) : (
            <ul className="tj-rows">
              {filteredQueue.map((x) => (
                <li key={x.id}>
                  <button className={`tj-qrow ${riskFilter === "focus" ? "is-hl" : ""}`} onClick={() => overlay.setDetailId(x.id)} title={`${x.site} · ${x.ticket}`}>
                    <span className="tj-q-site">
                      <b className="tj-q-site-name">{x.site}</b>
                      <small className="tj-q-ticket">{x.ticket}</small>
                    </span>
                    <span className="tj-q-team" title={x.team}><span className="tj-q-mlabel">Tim</span>{x.team}</span>
                    <span className="tj-q-reason" title={riskFilter === "hold" && x.isHold && x.kind !== "hold" ? `Hold · ${x.kendala}` : x.kendala}><span className="tj-q-mlabel">Kendala</span>{riskFilter === "hold" && x.isHold && x.kind !== "hold" ? `Hold · ${x.kendala}` : x.kendala}</span>
                    <span className={`tj-pill ${x.rem < 0 ? "is-crit" : "is-warn"}`}><i />{remLabel(x.rem)}</span>
                    <Icon name="chevron" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="tj-card tj-teams" aria-label="Performa tim">
          <div className="tj-teams-head">
            <h3>Performa tim</h3>
            <span>SLA {d.periodLabel.toLowerCase()}</span>
          </div>
          {teamRows.length === 0 ? <div className="tj-empty">Belum ada data tim</div> : (
            <ol className="tj-team-list">
              {teamRows.map((t, idx) => {
                const v = t.pct;
                const color = teamRankColor(t.rank, maxTeamRank);
                const active = selectedTeamCode.toLowerCase() === t.code.toLowerCase();
                return (
                  <li key={t.code}>
                    <button className={`tj-team ${active ? "is-on" : ""}`} aria-pressed={active} onClick={() => setSelectedTeamCode(active ? "all" : t.code)}>
                      <span className={`tj-rank ${idx === 0 && v != null ? "is-gold" : ""}`}>{String(idx + 1).padStart(2, "0")}</span>
                      <span className="tj-team-main">
                        <span className="tj-team-line"><b>{t.team}</b><em style={{ color: t.rank == null ? undefined : color }}>{pctText(v)}</em></span>
                        <span className="tj-bar"><i style={{ width: `${Math.max(0, Math.min(100, v ?? 0))}%`, background: color }} /><s style={{ left: `${SLA_TARGET}%` }} /></span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
          {selectedTeamCode !== "all" && (
            <section className="tj-team-tickets" aria-label={`Tiket ditangani tim ${selectedTeam?.name ?? selectedTeamCode}`}>
              <div className="tj-team-tickets-head">
                <h4>Tiket ditangani · {selectedTeam?.name ?? selectedTeamCode}</h4>
                <span>{nf0.format(selectedTeamTickets.length)}</span>
              </div>
              {!d.loaded ? <Skeleton rows={3} /> : selectedTeamTickets.length === 0 ? (
                <div className="tj-team-tickets-empty">Tidak ada tiket tim ini pada periode {d.periodLabel.toLowerCase()}.</div>
              ) : (
                <ul className="tj-team-ticket-list">
                  {selectedTeamTickets.map((ticket) => (
                    <li key={ticket.id}>
                      <button className="tj-team-ticket" onClick={() => overlay.setDetailId(ticket.id)}>
                        <span className="tj-team-ticket-main">
                          <b>{ticket.title || ticket.location || "—"}</b>
                          <small>{ticket.ticket || "Tanpa nomor tiket"} · {new Date(ticket.openedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</small>
                        </span>
                        <span className={`tj-team-ticket-status status-${ticketStatus(ticket).toLowerCase().replace(/\s+/g, "-")}`}>{ticketStatus(ticket)}</span>
                        <Icon name="chevron" size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <p className="tj-teams-note">{onTarget} dari {teamRows.length} tim mencapai target {SLA_TARGET}%</p>
        </article>
      </section>
    </div>
  );
}
