import type { Incident } from "./types";
import { fmtWIB, formatDurationShort } from "./sla";

const H = 3600_000;
const DAY = 24 * H;
const PAUSE_GAP_MS = H; // Jeda tanpa update baru dihitung setelah 1 jam tanpa log.
const DISPATCH_FLAG_MS = 2 * H;
const PAUSE_CONTEXT_MS = 6 * H;

const DISPATCH_RE = /menuju\s*lokasi|berangkat|\botw\b|meluncur/i;
const ONSITE_RE = /\bonsite\b|on\s*site|sampai\s*(di\s*)?lokasi|tiba\s*(di\s*)?lokasi|dilokasi/i;
const HOLD_START_RE = /\btt\s*sc\b|stop\s*clock|req\s*hold|\bhold\b/i;
const HOLD_END_RE = /\blanjut|resume|unhold|continue|tt\s*cont\b/i;
const LINK_UP_RE = /link\s*up/i;
const EXTERNAL_RE = /\bPU\b|\bbina\s*marga|\bdinas|\binstansi|\bizin|\bwarga|\bpolisi|\bsatpol|\bpemerintah/i;
const FIELD_COND_RE = /\bkeras|\bramai|\bmacet|\blalu\s*lintas|\bpedagang|\bhujan|\bbanjir|\bsulit/i;
const TECH_RE = /\bjoint|\bcore\b|\botdr|\bdpfo|\bjb\b|\bsplice|\brepair|\b(peng)?ukur|\bpengupasan|\bsambung/i;

export type Stage = "dispatch" | "travel" | "pause" | "hold" | "field" | "recovery";

const STAGE_LABEL: Record<Stage, string> = {
  dispatch: "Menunggu dispatch",
  travel: "Perjalanan",
  pause: "Jeda tanpa update",
  hold: "Hold",
  field: "Kerja lapangan (sisa waktu)",
  recovery: "Pemulihan (link up ke done)",
};

export type LogEntry = { at: number; msg: string };
export type HoldPeriod = { startedAt: number; endedAt: number | null; reason: string; source: "field" | "log" };
export type Cause = { category: string; stage: Stage; evidence: string[] };

export type RfoAnalysis = {
  startAt: number;
  stopAt: number;
  totalMs: number;
  slaHours: number;
  slaSec: number;
  overSla: boolean;
  stages: { key: Stage; label: string; ms: number }[];
  bottleneck: { key: Stage; label: string; ms: number; pct: number } | null;
  holds: HoldPeriod[];
  causes: Cause[];
  rfo: { label: string; evidence: string | null };
  draft: string;
};

const parseLogRefCache = new WeakMap<Incident, LogEntry[]>();
const parseLogVersionCache = new Map<
  string,
  { version: number; openedAt: number; count: number; lastItem: string; entries: LogEntry[] }
>();
const PARSE_LOG_CACHE_LIMIT = 2000;

/** Baris log dari actionItems: "DD/MM HH:MM — pesan". Tahun diambil dari tanggal buka tiket. */
export function parseLog(i: Incident): LogEntry[] {
  const byRef = parseLogRefCache.get(i);
  if (byRef) return byRef;

  const items = i.actionItems ?? [];
  const count = items.length;
  const lastItem = count ? String(items[count - 1]) : "";
  const version = i.version ?? 0;
  if (i.id) {
    const byVer = parseLogVersionCache.get(i.id);
    if (
      byVer &&
      byVer.version === version &&
      byVer.openedAt === i.openedAt &&
      byVer.count === count &&
      byVer.lastItem === lastItem
    ) {
      parseLogRefCache.set(i, byVer.entries);
      return byVer.entries;
    }
  }

  const out: LogEntry[] = [];
  const anchorYear = new Date(i.openedAt + 7 * H).getUTCFullYear();
  for (const item of items) {
    const m = String(item).match(/^(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})(?:\s+[—-]\s+(.*))?$/);
    if (!m) continue;
    const d = +m[1], mo = +m[2], hh = +m[3], mi = +m[4];
    let at = Date.UTC(anchorYear, mo - 1, d, hh - 7, mi);
    if (at < i.openedAt - 180 * DAY) at = Date.UTC(anchorYear + 1, mo - 1, d, hh - 7, mi);
    else if (at > i.openedAt + 180 * DAY) at = Date.UTC(anchorYear - 1, mo - 1, d, hh - 7, mi);
    out.push({ at, msg: (m[5] ?? "").trim() });
  }
  out.sort((a, b) => a.at - b.at);

  parseLogRefCache.set(i, out);
  if (i.id) {
    if (parseLogVersionCache.size >= PARSE_LOG_CACHE_LIMIT) parseLogVersionCache.clear();
    parseLogVersionCache.set(i.id, { version, openedAt: i.openedAt, count, lastItem, entries: out });
  }
  return out;
}

const RFO_PATTERNS: { re: RegExp; label: string }[] = [
  { re: /\bcut\b|putus/i, label: "Kabel putus (cut)" },
  { re: /\bLOS\b|loss\s*of\s*signal/i, label: "Loss of signal (LOS)" },
  { re: /redaman|power\s*(rendah|low|drop)|\bdB\b/i, label: "Redaman/power di luar batas" },
  { re: /kabel\s*(rusak|terganggu)|damage/i, label: "Kabel rusak" },
  { re: /perangkat|\bOLT\b|hardware|port\s*(mati|down)/i, label: "Gangguan perangkat/port" },
];

/** RFO (akar masalah teknis) dari log, bukan nama pelanggan/lokasi. */
export function detectRfo(entries: LogEntry[]): { label: string; evidence: string | null } {
  for (const r of RFO_PATTERNS) {
    const hit = entries.find((e) => r.re.test(e.msg));
    if (hit) return { label: r.label, evidence: `${fmt(hit.at)}: ${hit.msg}` };
  }
  return { label: "Link down, RFO belum terdeteksi dari log", evidence: null };
}

const reasonText = (msg: string) => {
  const m = msg.match(/(?:dikarenakan|dikarena|karena|krn|alasan)\s*[:\-]?\s*(.+)$/i);
  return (m ? m[1] : msg).trim() || "Tidak tercatat";
};

export function holdCategory(reason: string): string {
  const r = reason.toLowerCase();
  if (/divisi|tim\s*lain|other|support|material|jalur|route/.test(r)) return "Lintas tim/divisi";
  if (/akses|gedung|building|izin|security|clearance|site|instansi/.test(r)) return "Eksternal: akses/izin";
  if (/customer|pelanggan|user/.test(r)) return "Eksternal: pelanggan";
  if (/\bpln\b|\bcuaca|weather|\bhujan/.test(r)) return "Eksternal: PLN/cuaca";
  if (FIELD_COND_RE.test(r) || /lalulintas|lalu\s*lintas|pedagang|macet/.test(r)) return "Kondisi lapangan";
  return "Lainnya";
}

function holdPeriods(i: Incident, entries: LogEntry[]): HoldPeriod[] {
  if (i.holdHistory?.length) {
    return i.holdHistory.map((h) => ({ startedAt: h.startedAt, endedAt: h.endedAt ?? null, reason: h.reason || "Tidak tercatat", source: "field" as const }));
  }
  const out: HoldPeriod[] = [];
  let k = 0;
  while (k < entries.length) {
    const e = entries[k];
    if (!HOLD_START_RE.test(e.msg)) { k++; continue; }
    const markerIdx = entries.findIndex((x, j) => j > k && HOLD_END_RE.test(x.msg));
    const endIdx = markerIdx !== -1 ? markerIdx : k + 1;
    out.push({
      startedAt: e.at,
      endedAt: endIdx < entries.length ? entries[endIdx].at : null,
      reason: reasonText(e.msg),
      source: "log",
    });
    k = endIdx + 1;
  }
  return out;
}

const fmt = (t: number) => fmtWIB(t);
const dur = (ms: number) => formatDurationShort(Math.max(0, Math.round(ms / 1000)));

/** Analisis tahap, bottleneck, dan penyebab untuk tiket yang sudah link up / selesai. Null jika belum ada link up. */
export function analyzeIncident(i: Incident): RfoAnalysis | null {
  const stopAt = i.restoredAt ?? i.resolvedAt ?? null;
  if (stopAt == null) return null;
  const startAt = i.openedAt;
  const entries = parseLog(i);
  const within = entries.filter((e) => e.at >= startAt && e.at <= stopAt);

  const holds = holdPeriods(i, within).map((h) => ({ ...h, startedAt: Math.max(h.startedAt, startAt), endedAt: h.endedAt == null ? stopAt : Math.min(h.endedAt, stopAt) }))
    .filter((h) => h.endedAt > h.startedAt);
  const inHold = (t: number) => holds.some((h) => t >= h.startedAt && t < h.endedAt!);

  const dispatchEntry = within.find((e) => DISPATCH_RE.test(e.msg));
  const dispatchAt = dispatchEntry?.at ?? null;
  const onsiteEntry = within.find((e) => ONSITE_RE.test(e.msg) && (dispatchAt == null || e.at >= dispatchAt));

  const pauses: { start: number; end: number; before: string; after: string }[] = [];
  const nonHold = within.filter((e) => !inHold(e.at));
  for (let k = 1; k < nonHold.length; k++) {
    const prev = nonHold[k - 1], cur = nonHold[k];
    if (cur.at - prev.at >= PAUSE_GAP_MS && !holds.some((h) => h.startedAt < cur.at && h.endedAt! > prev.at)) {
      pauses.push({ start: prev.at, end: cur.at, before: prev.msg, after: cur.msg });
    }
  }

  const recoveryMs = i.resolvedAt != null && i.restoredAt != null ? Math.max(0, i.resolvedAt - i.restoredAt) : 0;
  const totalMs = Math.max(0, stopAt - startAt);
  const intervals: Record<Stage, { start: number; end: number }[]> = {
    dispatch: dispatchAt == null ? [] : [{ start: startAt, end: dispatchAt }],
    travel: dispatchAt != null && onsiteEntry ? [{ start: dispatchAt, end: onsiteEntry.at }] : [],
    pause: pauses.map(({ start, end }) => ({ start, end })),
    hold: holds.map((h) => ({ start: h.startedAt, end: h.endedAt! })),
    field: [],
    recovery: [],
  };
  const boundaries = new Set<number>([startAt, stopAt]);
  for (const ranges of Object.values(intervals)) {
    for (const range of ranges) {
      const start = Math.max(startAt, range.start);
      const end = Math.min(stopAt, range.end);
      if (end > start) { boundaries.add(start); boundaries.add(end); }
    }
  }
  const stageMs: Record<Stage, number> = { dispatch: 0, travel: 0, pause: 0, hold: 0, field: 0, recovery: recoveryMs };
  const priority: Stage[] = ["hold", "pause", "dispatch", "travel"];
  const points = [...boundaries].sort((a, b) => a - b);
  for (let k = 1; k < points.length; k++) {
    const start = points[k - 1], end = points[k];
    if (end <= start) continue;
    const midpoint = (start + end) / 2;
    const stage = priority.find((key) => intervals[key].some((range) => midpoint >= range.start && midpoint < range.end)) ?? "field";
    stageMs[stage] += end - start;
  }

  const stages = (Object.keys(STAGE_LABEL) as Stage[]).map((key) => ({ key, label: STAGE_LABEL[key], ms: stageMs[key] }));
  const stageTotalMs = stages.reduce((sum, stage) => sum + stage.ms, 0);
  const measured = stages.filter((s) => s.key !== "field" && s.ms > 0).sort((a, b) => b.ms - a.ms);
  const top = measured[0] ?? stages.find((s) => s.key === "field");
  const bottleneck = top && top.ms > 0 && stageTotalMs > 0
    ? { key: top.key, label: top.label, ms: top.ms, pct: (top.ms / stageTotalMs) * 100 }
    : null;

  const causes: Cause[] = [];
  if (stageMs.dispatch > DISPATCH_FLAG_MS) {
    causes.push({
      category: "Dispatch lambat",
      stage: "dispatch",
      evidence: [
        `TT release ${fmt(startAt)}`,
        dispatchAt != null ? `Berangkat ${fmt(dispatchAt)}` : "Tidak ada log berangkat",
        "Alasan tidak tercatat di log",
      ],
    });
  }
  for (const p of pauses) {
    const ctx = within.filter((e) => e.at >= p.start - PAUSE_CONTEXT_MS && e.at <= p.end);
    const ext = ctx.find((e) => EXTERNAL_RE.test(e.msg));
    causes.push({
      category: ext ? "Eksternal: instansi/akses" : "Jeda tanpa alasan terdeteksi",
      stage: "pause",
      evidence: [...(ext ? [`${fmt(ext.at)}: ${ext.msg}`] : []), `${fmt(p.start)}: ${p.before}`, `${fmt(p.end)}: ${p.after}`],
    });
  }
  for (const h of holds) {
    causes.push({ category: holdCategory(h.reason), stage: "hold", evidence: [`${fmt(h.startedAt)}: ${h.reason} (${h.source === "field" ? "hold lapangan" : "log"})`] });
  }
  const cond = within.filter((e) => FIELD_COND_RE.test(e.msg));
  if (cond.length) causes.push({ category: "Kondisi lapangan", stage: "field", evidence: cond.slice(0, 3).map((e) => `${fmt(e.at)}: ${e.msg}`) });

  const tech = within.filter((e) => TECH_RE.test(e.msg));
  if (tech.length) causes.push({ category: "Teknis perbaikan", stage: "field", evidence: tech.slice(0, 3).map((e) => `${fmt(e.at)}: ${e.msg}`) });

  const slaSec = Math.max(60, i.slaHours * 3600);
  const logHoldSec = holds.filter((h) => h.source === "log").reduce((s, h) => s + (h.endedAt! - h.startedAt) / 1000, 0);
  const effectiveSec = totalMs / 1000 - (i.pausedSeconds ?? 0) - logHoldSec;
  const overSla = effectiveSec > slaSec;

  const storedRfo = i.notes?.match(/(?:^|\n)\s*RFO:\s*([^\n]+)/i)?.[1]?.trim();
  const root = storedRfo ? { label: storedRfo, evidence: "Diisi dari laporan tiket" } : detectRfo(within);
  const keyLines = within.filter((e) => e.msg && (DISPATCH_RE.test(e.msg) || ONSITE_RE.test(e.msg) || HOLD_START_RE.test(e.msg) || TECH_RE.test(e.msg) || LINK_UP_RE.test(e.msg))).slice(0, 8);
  const causeLines = causes.map((c) => `- ${c.category}${c.evidence[0] ? `: ${c.evidence[0]}` : ""}`);
  const draft = [
    `RFO: ${root.label}${root.evidence ? ` (bukti: ${root.evidence})` : ""}`,
    "TINDAKAN:",
    ...keyLines.map((e) => `- ${fmt(e.at)}: ${e.msg}`),
    `DAMPAK: Down ${fmt(startAt)} s/d ${fmt(stopAt)} (${dur(totalMs)}). SLA ${i.slaHours} jam: ${overSla ? "Over SLA" : "Dalam SLA"} (${dur(effectiveSec * 1000)}).`,
    "MATERIAL: Tidak tercatat di data. Diisi oleh tim.",
    "ANALISIS:",
    bottleneck ? `- Bottleneck: ${bottleneck.label} (${dur(bottleneck.ms)}, ${bottleneck.pct.toFixed(0)}%)` : "- Bottleneck: tidak terdeteksi",
    ...stages.filter((s) => s.ms > 0).map((s) => `- ${s.label}: ${dur(s.ms)}`),
    "PENYEBAB:",
    ...(causeLines.length ? causeLines : ["- Tidak terdeteksi dari log"]),
  ].join("\n");

  return {
    startAt, stopAt, totalMs, slaHours: i.slaHours, slaSec, overSla,
    stages, bottleneck, holds, causes, rfo: root, draft,
  };
}

export type BottleneckTicket = {
  id: string;
  ticket: string;
  title: string;
  location: string;
  bottleneck: { label: string; ms: number } | null;
  detail: string;
};

export type BottleneckSummary = {
  count: number;
  overSla: number;
  byStage: { key: Stage; label: string; count: number; totalMs: number; tickets: BottleneckTicket[] }[];
  byCategory: { category: string; count: number; tickets: BottleneckTicket[] }[];
};

function causeDetail(c: Cause, a: RfoAnalysis): string {
  if (c.stage === "dispatch") {
    const ms = a.stages.find((s) => s.key === "dispatch")?.ms ?? 0;
    return `Dispatch ${dur(ms)}, alasan tidak tercatat`;
  }
  return c.evidence[0] ?? c.category;
}

/** Ringkasan bottleneck dan penyebab untuk sekumpulan tiket yang sudah link up / selesai. */
export function summarizeBottlenecks(list: Incident[]): BottleneckSummary {
  const stageMap = new Map<Stage, { count: number; totalMs: number; tickets: BottleneckTicket[] }>();
  const catMap = new Map<string, { count: number; tickets: BottleneckTicket[] }>();
  let count = 0, overSla = 0;
  for (const i of list) {
    const a = analyzeIncident(i);
    if (!a) continue;
    count++;
    if (a.overSla) overSla++;
    const base = {
      id: i.id,
      ticket: i.ticket,
      title: i.title,
      location: i.location,
      bottleneck: a.bottleneck ? { label: a.bottleneck.label, ms: a.bottleneck.ms } : null,
    };
    if (a.bottleneck) {
      const s = stageMap.get(a.bottleneck.key) ?? { count: 0, totalMs: 0, tickets: [] };
      s.count++;
      s.totalMs += a.bottleneck.ms;
      s.tickets.push({ ...base, detail: `${a.bottleneck.label}: ${dur(a.bottleneck.ms)}` });
      stageMap.set(a.bottleneck.key, s);
    }
    for (const category of new Set(a.causes.map((x) => x.category))) {
      const related = a.causes.filter((x) => x.category === category);
      const c = catMap.get(category) ?? { count: 0, tickets: [] };
      c.count++;
      c.tickets.push({ ...base, detail: causeDetail(related[0], a) + (related.length > 1 ? ` (+${related.length - 1})` : "") });
      catMap.set(category, c);
    }
  }
  const byDuration = (a: BottleneckTicket, b: BottleneckTicket) => (b.bottleneck?.ms ?? 0) - (a.bottleneck?.ms ?? 0);
  return {
    count,
    overSla,
    byStage: [...stageMap.entries()]
      .map(([key, v]) => ({ key, label: STAGE_LABEL[key], count: v.count, totalMs: v.totalMs, tickets: v.tickets.sort(byDuration) }))
      .sort((a, b) => b.count - a.count),
    byCategory: [...catMap.entries()]
      .map(([category, v]) => ({ category, count: v.count, tickets: v.tickets.sort(byDuration) }))
      .sort((a, b) => b.count - a.count),
  };
}
