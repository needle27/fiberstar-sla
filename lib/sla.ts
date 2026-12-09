import type { Filter, Incident, Sort } from "./types";

export const DEFAULT_SLA_HOURS = 6;

export const slaDurationSec = (i: Incident) => Math.max(60, i.slaHours * 3600);

/** Detik tersisa; <= 0 berarti lewat SLA. */
export function signedRemaining(i: Incident, now: number): number {
  const ref =
    i.isResolved && i.resolvedAt != null
      ? i.resolvedAt
      : i.isPaused && i.pauseStartedAt != null
        ? i.pauseStartedAt
        : now;
  const deadline = i.openedAt + slaDurationSec(i) * 1000;
  return (deadline - ref) / 1000 + i.pausedSeconds;
}

export const isOverdue = (i: Incident, now: number) =>
  !i.isResolved && signedRemaining(i, now) <= 0;

export function isCritical(i: Incident, now: number) {
  if (i.isResolved || i.isPaused) return false;
  const r = signedRemaining(i, now);
  return r > 0 && r <= 3600;
}

export function isWarning(i: Incident, now: number) {
  if (i.isResolved || i.isPaused) return false;
  const r = signedRemaining(i, now);
  return r > 3600 && r <= 7200;
}

export function progress(i: Incident, now: number) {
  const d = slaDurationSec(i);
  return Math.min(1, Math.max(0, (d - signedRemaining(i, now)) / d));
}

export function formatHMS(total: number) {
  const s = Math.max(0, Math.floor(total));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

export function countdown(i: Incident, now: number) {
  const r = signedRemaining(i, now);
  return r > 0 ? formatHMS(Math.ceil(r)) : `+${formatHMS(Math.floor(-r))}`;
}

export function badge(i: Incident, now: number) {
  if (i.isResolved) return "DONE";
  if (i.isPaused) return isOverdue(i, now) ? "HOLD (OVER)" : "HOLD";
  if (isOverdue(i, now)) return "OVER SLA";
  return i.status || "DOWN";
}

export type Tone = "done" | "hold" | "over" | "crit" | "warn" | "ok";
export function tone(i: Incident, now: number): Tone {
  if (i.isResolved) return "done";
  if (i.isPaused) return "hold";
  if (isOverdue(i, now)) return "over";
  if (isCritical(i, now)) return "crit";
  if (isWarning(i, now)) return "warn";
  return "ok";
}

export function counts(list: Incident[], now: number) {
  const c = { all: list.length, active: 0, critical: 0, overdue: 0, paused: 0, resolved: 0 };
  for (const i of list) {
    if (i.isResolved) c.resolved++;
    else {
      if (i.isPaused) c.paused++;
      else {
        c.active++;
        if (isCritical(i, now)) c.critical++;
      }
      if (isOverdue(i, now)) c.overdue++;
    }
  }
  return c as Record<Filter, number>;
}

function matches(i: Incident, q: string) {
  if (!q) return true;
  return [i.title, i.ticket, i.secondaryTicket, i.crt, i.location, i.device, i.portPon, i.pic, i.tim, i.status, i.kind]
    .some((v) => v.toLowerCase().includes(q));
}

export function visible(list: Incident[], filter: Filter, sort: Sort, query: string, now: number) {
  const q = query.trim().toLowerCase();
  const f = list.filter((i) => {
    if (!matches(i, q)) return false;
    switch (filter) {
      case "all": return true;
      case "active": return !i.isResolved && !i.isPaused;
      case "critical": return isCritical(i, now);
      case "overdue": return isOverdue(i, now);
      case "paused": return !i.isResolved && i.isPaused;
      case "resolved": return i.isResolved;
    }
  });
  const grp = (i: Incident) => (i.isResolved ? 2 : i.isPaused ? 1 : 0);
  if (sort === "urgent")
    return f.sort((a, b) => {
      if (grp(a) !== grp(b)) return grp(a) - grp(b);
      const d = signedRemaining(a, now) - signedRemaining(b, now);
      if (Math.abs(d) > 0.5) return d;
      return b.createdAt - a.createdAt;
    });
  if (sort === "newest") return f.sort((a, b) => b.updatedAt - a.updatedAt);
  return f.sort((a, b) => a.ticket.localeCompare(b.ticket, undefined, { numeric: true }));
}

const wibFmt = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export function fmtWIB(ts: number) {
  return wibFmt.format(new Date(ts)).replace(",", "").replace(/\./g, ":") + " WIB";
}

/** Gabungkan hasil parse ke daftar yang ada (cocokkan lewat nomor tiket). */
export function mergeIngest(existing: Incident[], parsed: Incident[], now: number) {
  const list = [...existing];
  const touched: Incident[] = [];
  let added = 0;
  let updated = 0;
  for (const p of parsed) {
    const key = p.ticket.trim().toUpperCase();
    const idx = key && key !== "-" ? list.findIndex((e) => e.ticket.trim().toUpperCase() === key) : -1;
    if (idx >= 0) {
      const e = { ...list[idx] };
      e.kind = p.kind;
      if (p.title) e.title = p.title;
      if (p.secondaryTicket) e.secondaryTicket = p.secondaryTicket;
      if (p.crt) e.crt = p.crt;
      if (p.location !== "-") e.location = p.location;
      if (p.address) e.address = p.address;
      if (p.device !== "-") e.device = p.device;
      if (p.portPon !== "-") e.portPon = p.portPon;
      if (p.impact > 0) e.impact = p.impact;
      if (p.pic !== "-") e.pic = p.pic;
      if (p.tim !== "-") e.tim = p.tim;
      if (p.contact) e.contact = p.contact;
      if (p.openTimeSource === "Open Date/Time" || e.openTimeSource === "Waktu Paste") {
        e.openedAt = p.openedAt;
        e.openTimeSource = p.openTimeSource;
      }
      e.status = p.status;
      if (p.complaints.length) e.complaints = p.complaints;
      if (p.actionItems.length) e.actionItems = p.actionItems;
      e.rawText = p.rawText;
      if (p.isResolved && !e.isResolved) {
        e.isResolved = true;
        e.resolvedAt = now;
      }
      e.updatedAt = now;
      list[idx] = e;
      touched.push(e);
      updated++;
    } else {
      list.unshift(p);
      touched.push(p);
      added++;
    }
  }
  return { list, touched, added, updated };
}

export const SLA_TARGET = 95;

export type Kpi = {
  total: number;
  met: number;
  breached: number;
  running: number;
  paused: number;
  /** Persentase tiket yang memenuhi SLA dari tiket yang sudah final (selesai / sudah lewat SLA). null jika belum ada data. */
  pct: number | null;
};

function emptyKpi(): Kpi {
  return { total: 0, met: 0, breached: 0, running: 0, paused: 0, pct: null };
}

function addKpi(k: Kpi, i: Incident, now: number) {
  k.total++;
  if (i.isResolved) {
    if (signedRemaining(i, now) >= 0) k.met++;
    else k.breached++;
  } else if (isOverdue(i, now)) k.breached++;
  else if (i.isPaused) k.paused++;
  else k.running++;
}

function finishKpi(k: Kpi) {
  const done = k.met + k.breached;
  k.pct = done ? (k.met / done) * 100 : null;
  return k;
}

export function kpiAll(list: Incident[], now: number): Kpi {
  const k = emptyKpi();
  for (const i of list) addKpi(k, i, now);
  return finishKpi(k);
}

export function kpiByTeam(list: Incident[], now: number): (Kpi & { team: string })[] {
  const m = new Map<string, Kpi>();
  for (const i of list) {
    const t = i.tim && i.tim !== "-" ? i.tim.trim() : "Tanpa Tim";
    if (!m.has(t)) m.set(t, emptyKpi());
    addKpi(m.get(t)!, i, now);
  }
  return [...m.entries()]
    .map(([team, k]) => ({ team, ...finishKpi(k) }))
    .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || b.total - a.total);
}
