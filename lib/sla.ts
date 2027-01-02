import type { Filter, Incident, KpiPeriod, Sort, Team } from "./types";
import { FILTER_KEYS } from "./filters";
import { formatTeamDisplay, splitTeamCodes } from "./teams";

export const DEFAULT_SLA_HOURS = 6;
export const SLA_TARGET = 95;
const WIB_OFFSET_MS = 7 * 3600_000;

const OPEN_TIME_SOURCE_LABELS: Record<string, string> = {
  "Open Date/Time": "Open Date/Time",
  "TT Release": "TT Release",
  "Log Awal": "Log awal",
  "ID Tiket": "ID tiket",
  "Waktu Paste": "Waktu paste",
  Manual: "Manual",
};

export const openTimeSourceLabel = (source: string) => OPEN_TIME_SOURCE_LABELS[source] ?? source;

export const slaDurationSec = (i: Incident) => Math.max(60, i.slaHours * 3600);

/** Link up / close sudah terjadi: SLA berhenti (tiket Done atau menunggu RFO). */
export const isStopped = (i: Incident) => i.isResolved || (i.restoredAt ?? null) !== null;

/** Waktu SLA berhenti: link up bila ada, lalu close. */
export const stopTime = (i: Incident): number | null => {
  const close = i.isResolved && i.resolvedAt != null ? i.resolvedAt : null;
  const restore = i.restoredAt ?? null;
  if (close != null && restore != null) return Math.min(close, restore);
  return close ?? restore;
};

/** Total detik Hold (termasuk sesi Hold yang sedang berjalan). */
export function totalPausedSec(i: Incident, now: number): number {
  const running =
    i.isPaused && i.pauseStartedAt != null && !i.isResolved
      ? Math.max(0, (now - i.pauseStartedAt) / 1000)
      : 0;
  return i.pausedSeconds + running;
}

/** Detik tersisa; <= 0 berarti berstatus Over SLA. Berhenti saat Done atau link up. */
export function signedRemaining(i: Incident, now: number): number {
  const stop = stopTime(i);
  const ref =
    stop != null
      ? stop
      : i.isPaused && i.pauseStartedAt != null
        ? i.pauseStartedAt
        : now;
  const deadline = i.openedAt + slaDurationSec(i) * 1000;
  return (deadline - ref) / 1000 + i.pausedSeconds;
}

/** Durasi kerja efektif (detik) dari open sampai link up/close, dikurangi waktu Hold. */
export function repairDurationSec(i: Incident): number | null {
  const stop = stopTime(i);
  if (!i.isResolved || stop == null) return null;
  return Math.max(0, (stop - i.openedAt) / 1000 - i.pausedSeconds);
}

/** Tiket masih berjalan dan berstatus Over SLA (belum link up / close). */
export const isOverdue = (i: Incident, now: number) =>
  !isStopped(i) && signedRemaining(i, now) <= 0;

/** Breached SLA: masih berjalan setelah deadline, atau berhenti (link up/close) setelah deadline. */
export const isLate = (i: Incident, now: number) =>
  isOverdue(i, now) || (isStopped(i) && signedRemaining(i, now) < 0);

/** Tiket Done yang diselesaikan setelah deadline SLA. */
export const isDoneLate = (i: Incident, now: number) =>
  i.isResolved && signedRemaining(i, now) < 0;

export function isCritical(i: Incident, now: number) {
  if (isStopped(i) || i.isPaused) return false;
  const r = signedRemaining(i, now);
  return r > 0 && r <= 3600;
}

export function isWarning(i: Incident, now: number) {
  if (isStopped(i) || i.isPaused) return false;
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

export function formatDurationShort(sec: number | null) {
  if (sec == null) return "–";
  const mins = Math.max(0, Math.round(sec / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}j` : `${h}j ${m}m`;
}

export function countdown(i: Incident, now: number) {
  const r = signedRemaining(i, now);
  return r > 0 ? formatHMS(Math.ceil(r)) : `+${formatHMS(Math.floor(-r))}`;
}

/**
 * Waktu berjalan dari open sampai sekarang, atau sampai close/link up.
 * Waktu Hold dikurangkan karena SLA juga berhenti selama Hold.
 */
export function elapsedSec(i: Incident, now: number): number {
  const stop = stopTime(i);
  const end = stop != null ? stop : i.isPaused && i.pauseStartedAt != null ? i.pauseStartedAt : now;
  return Math.max(0, (end - i.openedAt) / 1000 - totalPausedSec(i, end));
}

/** Waktu berjalan dalam format ringkas, mis. "3h 22m". */
export function elapsedLabel(i: Incident, now: number): string {
  return formatDurationShort(Math.round(elapsedSec(i, now)));
}

export function badge(i: Incident, now: number) {
  if (i.isResolved) return i.isArchived ? "ARCHIVED" : "DONE";
  if (i.restoredAt != null) return "WAITING RFO";
  if (i.isPaused) return isOverdue(i, now) ? "HOLD (OVER)" : "HOLD";
  if (isOverdue(i, now)) return "OVER SLA";
  return i.status || "DOWN";
}

export type Tone = "done" | "hold" | "over" | "crit" | "warn" | "ok";
export function tone(i: Incident, now: number): Tone {
  if (i.isResolved) return isLate(i, now) ? "crit" : "done";
  if (i.isPaused) return "hold";
  if (isOverdue(i, now)) return "over";
  if (isCritical(i, now)) return "crit";
  if (isWarning(i, now)) return "warn";
  return "ok";
}

/** Lengkapi field yang mungkin tidak ada pada data lama (cache HP / Redis versi sebelumnya). */
export function normalizeIncident(input: Incident): Incident {
  const i = { ...input };
  i.kind = i.kind ?? "TIKET";
  if (!i.title) i.title = "Tiket tanpa judul";
  if (!i.ticket) i.ticket = "-";
  i.secondaryTicket = i.secondaryTicket ?? "";
  i.crt = i.crt ?? "";
  if (!i.location) i.location = "-";
  i.address = i.address ?? "";
  if (!i.device) i.device = "-";
  if (!i.portPon) i.portPon = "-";
  if (!Number.isFinite(i.impact)) i.impact = 0;
  if (!i.pic) i.pic = "-";
  if (!i.tim) i.tim = "-";
  i.contact = i.contact ?? "";
  if (!Number.isFinite(i.openedAt)) i.openedAt = i.createdAt ?? Date.now();
  i.openTimeSource = i.openTimeSource ?? "Waktu Paste";
  if (!Number.isFinite(i.slaHours) || i.slaHours <= 0) i.slaHours = DEFAULT_SLA_HOURS;
  if (!i.status) i.status = "DOWN";
  i.complaints = Array.isArray(i.complaints) ? i.complaints : [];
  i.actionItems = Array.isArray(i.actionItems) ? i.actionItems : [];
  i.rawText = i.rawText ?? "";
  i.isPaused = !!i.isPaused;
  if (!Number.isFinite(i.pausedSeconds)) i.pausedSeconds = 0;
  i.pauseStartedAt = i.pauseStartedAt ?? null;
  i.isResolved = !!i.isResolved;
  i.resolvedAt = i.resolvedAt ?? null;
  i.isArchived = !!i.isArchived;
  i.archivedAt = i.archivedAt ?? null;
  i.restoredAt = i.restoredAt ?? null;
  if (!Number.isFinite(i.version)) i.version = 1;
  if (!Number.isFinite(i.createdAt)) i.createdAt = i.openedAt;
  if (!Number.isFinite(i.updatedAt)) i.updatedAt = i.createdAt;
  return i;
}

export function counts(list: Incident[], now: number) {
  const c = Object.fromEntries(FILTER_KEYS.map((k) => [k, 0])) as Record<Filter, number>;
  for (const i of list) {
    if (i.isArchived) {
      c.archived++;
      continue;
    }
    c.all++;
    if (isDoneLate(i, now)) c.late++;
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
  return c;
}

function matches(i: Incident, q: string) {
  if (!q) return true;
  return [
    i.title,
    i.ticket,
    i.secondaryTicket,
    i.crt,
    i.location,
    i.address,
    i.device,
    i.portPon,
    i.pic,
    i.tim,
    i.contact,
    i.status,
    i.kind,
    i.notes ?? "",
    i.holdReason ?? "",
    ...i.complaints,
    ...i.actionItems,
  ].some((v) => v.toLowerCase().includes(q));
}

export function visible(list: Incident[], filter: Filter, sort: Sort, query: string, now: number) {
  const q = query.trim().toLowerCase();
  const f = list.filter((i) => {
    if (!matches(i, q)) return false;
    if (filter === "archived") return !!i.isArchived;
    if (i.isArchived) return false;
    switch (filter) {
      case "all": return true;
      case "active": return !i.isResolved && !i.isPaused;
      case "critical": return isCritical(i, now);
      case "overdue": return isOverdue(i, now);
      case "late": return isDoneLate(i, now);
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

const wibFullFmt = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export function fmtWIBFull(ts: number) {
  return wibFullFmt.format(new Date(ts)).replace(",", "").replace(/\./g, ":") + " WIB";
}

/** Konversi epoch ms ke string input datetime-local dalam WIB (YYYY-MM-DDTHH:mm). */
export function toWibInputValue(ts: number): string {
  const d = new Date(ts + WIB_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** Parse nilai input datetime-local (dianggap WIB) menjadi epoch ms. */
export function fromWibInputValue(val: string): number | null {
  const m = val.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return Date.UTC(y, mo - 1, d, h, mi) - WIB_OFFSET_MS;
}

/** Kunci nomor tiket/INC yang dinormalisasi (dipakai bersama oleh klien, server, dan API). */
export const normalizeTicketKey = (v: unknown) => String(v ?? "").trim().toUpperCase();
const ticketKey = normalizeTicketKey;
const realTicket = (v: unknown) => {
  const k = ticketKey(v);
  return k && k !== "-" ? k : "";
};

/** Gabungkan hasil parse ke daftar yang ada (cocokkan lewat nomor tiket global). */
export function mergeIngest(existing: Incident[], parsed: Incident[], now: number) {
  const list = [...existing];
  const byTicket = new Map<string, number[]>();
  list.forEach((e, idx) => {
    const k = realTicket(e.ticket);
    if (!k) return;
    const bucket = byTicket.get(k);
    if (bucket) bucket.push(idx);
    else byTicket.set(k, [idx]);
  });
  const touched: Incident[] = [];
  const inserted: Incident[] = [];
  const insertedByTicket = new Map<string, number[]>();
  let added = 0;
  let updated = 0;

  const mergeInto = (e: Incident, p: Incident) => {
    // Pertahankan areaId yang sudah ada; isi bila record lama belum punya.
    if (!e.areaId && p.areaId) e.areaId = p.areaId;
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
    if (p.notes && !e.notes) e.notes = p.notes;
    if (p.isResolved) {
      e.isResolved = true;
      e.resolvedAt = p.resolvedAt ?? e.resolvedAt ?? now;
    } else if (!p.isResolved && e.isArchived) {
      e.isArchived = false;
      e.archivedAt = null;
    }
    e.restoredAt = p.restoredAt ?? null;
    e.version = (e.version ?? 0) + 1;
    e.updatedAt = now;
  };

  for (const p of parsed) {
    const key = realTicket(p.ticket);
    const idx = key ? byTicket.get(key)?.find((i) => {
      const e = list[i];
      // Nomor tiket/INC dianggap unik global. Kecocokan tetap diterima bila
      // salah satu record lama belum punya areaId (data legacy) agar tidak dobel.
      return !e.areaId || !p.areaId || e.areaId === p.areaId;
    }) : undefined;

    if (idx !== undefined) {
      const e = { ...list[idx] };
      mergeInto(e, p);
      list[idx] = e;
      touched.push(e);
      updated++;
      continue;
    }

    const insIdx = key ? insertedByTicket.get(key)?.find((i) => {
      const e = inserted[i];
      return !e.areaId || !p.areaId || e.areaId === p.areaId;
    }) : undefined;
    if (insIdx !== undefined) {
      const e = inserted[insIdx];
      mergeInto(e, p);
      // `touched` sudah menyimpan referensi item ini saat pertama kali ditambahkan.
      updated++;
      continue;
    }

    const item = { ...p, version: 1 };
    const newIdx = inserted.length;
    inserted.push(item);
    touched.push(item);
    added++;
    if (key) {
      const bucket = insertedByTicket.get(key);
      if (bucket) bucket.push(newIdx);
      else insertedByTicket.set(key, [newIdx]);
    }
  }
  // Pertahankan urutan asli: item baru di depan (seperti unshift), lalu item lama.
  return { list: inserted.length ? [...inserted.reverse(), ...list] : list, touched, added, updated };
}

const WEEK_PERIOD_RE = /^w[1-5]$/;

export function weekPeriodBounds(period: KpiPeriod, now: number): { start: number; end: number } | null {
  if (!WEEK_PERIOD_RE.test(period)) return null;
  const week = Number(period.slice(1));
  const d = new Date(now + WIB_OFFSET_MS);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const startDay = (week - 1) * 7 + 1;
  if (startDay > daysInMonth) return null;
  const endDay = Math.min(startDay + 6, daysInMonth);
  return {
    start: Date.UTC(y, mo, startDay) - WIB_OFFSET_MS,
    end: Date.UTC(y, mo, endDay + 1) - WIB_OFFSET_MS,
  };
}

export function periodBounds(period: KpiPeriod, now: number): { start: number; end: number } {
  if (period === "all") return { start: Number.NEGATIVE_INFINITY, end: Number.POSITIVE_INFINITY };
  const d = new Date(now + WIB_OFFSET_MS);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const todayStart = Date.UTC(y, mo, d.getUTCDate()) - WIB_OFFSET_MS;
  if (period === "today") return { start: todayStart, end: todayStart + 86_400_000 };
  if (period === "month") return { start: Date.UTC(y, mo, 1) - WIB_OFFSET_MS, end: Date.UTC(y, mo + 1, 1) - WIB_OFFSET_MS };
  return weekPeriodBounds(period, now) ?? { start: todayStart, end: todayStart + 86_400_000 };
}

/** Opsi periode: Hari ini, Minggu 1..Minggu N pada bulan berjalan, Bulan ini, Semua. */
export function kpiPeriodOptions(now: number): { key: KpiPeriod; label: string }[] {
  const d = new Date(now + WIB_OFFSET_MS);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const weeks = Math.ceil(daysInMonth / 7);
  const out: { key: KpiPeriod; label: string }[] = [{ key: "today", label: "Hari ini" }];
  for (let w = 1; w <= weeks; w++) out.push({ key: `w${w}` as KpiPeriod, label: `Minggu ${w}` });
  out.push({ key: "month", label: "Bulan ini" }, { key: "all", label: "Semua" });
  return out;
}

export function kpiPeriodLabel(period: KpiPeriod, now: number): string {
  if (WEEK_PERIOD_RE.test(period)) return `Minggu ${period.slice(1)}`;
  return kpiPeriodOptions(now).find((p) => p.key === period)?.label ?? "All";
}

export type TicketCategory = "BB/FB" | "LMS";

/** Kategori tiket: BB/FB memakai nomor INC, LMS memakai nomor TT. */
export function ticketCategory(i: Pick<Incident, "ticket" | "kind">): TicketCategory {
  const ticket = String(i.ticket ?? "").trim().toUpperCase();
  if (ticket.startsWith("INC")) return "BB/FB";
  if (/^T\d/.test(ticket)) return "LMS";
  return i.kind === "FISHBONE" || i.kind === "INCIDENT" ? "BB/FB" : "LMS";
}

export function ticketCategoryCounts(list: Incident[]): Record<TicketCategory, number> {
  const out: Record<TicketCategory, number> = { "BB/FB": 0, LMS: 0 };
  for (const i of list) out[ticketCategory(i)]++;
  return out;
}

const wibYmd = (ts: number) => {
  const d = new Date(ts + WIB_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
};

/** Rentang tanggal WIB untuk periode KPI, untuk dipakai filter tanggal halaman Tiket. */
export function periodDateRange(period: KpiPeriod, now: number): { from: string; to: string } {
  if (period === "all") return { from: "", to: "" };
  const bounds = periodBounds(period, now);
  const d = new Date(now + WIB_OFFSET_MS);
  const todayEnd = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) + 86_400_000 - WIB_OFFSET_MS;
  const to = Math.min(bounds.end, todayEnd);
  return { from: wibYmd(bounds.start), to: wibYmd(to - 1) };
}

/** Filter tiket berdasarkan periode WIB (mencakup tiket aktif maupun yang sudah diarsipkan). */
export function filterByPeriod(list: Incident[], period: KpiPeriod, now: number): Incident[] {
  if (period === "all") return list;
  const { start, end } = periodBounds(period, now);
  return list.filter((i) => i.openedAt >= start && i.openedAt < end);
}

/** Filter tiket berdasarkan rentang tanggal WIB (YYYY-MM-DD, inklusif) memakai waktu dibuka. */
export function filterByDateRange(list: Incident[], fromDate: string, toDate: string): Incident[] {
  const parse = (val: string, endOfDay: boolean): number | null => {
    const m = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const [, y, mo, d] = m.map(Number);
    return Date.UTC(y, mo - 1, d) - WIB_OFFSET_MS + (endOfDay ? 86_400_000 : 0);
  };
  const start = parse(fromDate, false);
  const end = parse(toDate, true);
  if (start == null && end == null) return list;
  return list.filter((i) => {
    if (i.openedAt == null || !Number.isFinite(i.openedAt)) return false;
    if (start != null && i.openedAt < start) return false;
    if (end != null && i.openedAt >= end) return false;
    return true;
  });
}

/** Filter tiket selesai berdasarkan tanggal resolvedAt dalam periode WIB. */
export function filterByResolvedPeriod(list: Incident[], period: KpiPeriod, now: number): Incident[] {
  const { start, end } = periodBounds(period, now);
  return list.filter((i) => i.resolvedAt != null && Number.isFinite(i.resolvedAt) && i.resolvedAt >= start && i.resolvedAt < end);
}

/** Hitung tiket resolved per tim berdasarkan tanggal selesai dalam periode WIB. */
export function resolvedCountsByTeam(list: Incident[], period: KpiPeriod, now: number): Map<string, number> {
  const { start, end } = periodBounds(period, now);
  const counts = new Map<string, number>();
  for (const incident of list) {
    const resolvedAt = incident.resolvedAt;
    if (!incident.isResolved || resolvedAt == null || !Number.isFinite(resolvedAt) || resolvedAt < start || resolvedAt >= end) continue;
    for (const code of splitTeamCodes(incident.tim)) {
      const key = code.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

export type Kpi = {
  total: number;
  met: number;
  breached: number;
  running: number;
  paused: number;
  /** Persentase tiket yang memenuhi SLA dari tiket yang sudah final (selesai / berstatus Over SLA). null jika belum ada data. */
  pct: number | null;
  /** Rata-rata durasi perbaikan (detik) untuk tiket yang sudah selesai (dikurangi waktu Hold). */
  mttrSeconds: number | null;
};

type KpiAcc = Kpi & { _durSum: number; _durCnt: number };

function emptyKpi(): KpiAcc {
  return { total: 0, met: 0, breached: 0, running: 0, paused: 0, pct: null, mttrSeconds: null, _durSum: 0, _durCnt: 0 };
}

function addKpi(k: KpiAcc, i: Incident, now: number, support = false) {
  k.total++;
  if (support) return;
  if (i.isResolved) {
    if (signedRemaining(i, now) >= 0) k.met++;
    else k.breached++;
    const dur = repairDurationSec(i);
    if (dur != null) {
      k._durSum += dur;
      k._durCnt++;
    }
  } else if (isOverdue(i, now)) k.breached++;
  else if (i.isPaused) k.paused++;
  else k.running++;
}

function finishKpi(k: KpiAcc): Kpi {
  const done = k.met + k.breached;
  return {
    total: k.total,
    met: k.met,
    breached: k.breached,
    running: k.running,
    paused: k.paused,
    pct: done ? (k.met / done) * 100 : null,
    mttrSeconds: k._durCnt ? k._durSum / k._durCnt : null,
  };
}

export function kpiAll(list: Incident[], now: number): Kpi {
  const k = emptyKpi();
  for (const i of list) addKpi(k, i, now);
  return finishKpi(k);
}

export type TeamTier = "elite" | "target" | "chase" | "focus" | "standby";

export type TeamKpi = Kpi & {
  /** Kode tim (foreign key di tiket). */
  code: string;
  /** Nama tim / manusia untuk ditampilkan. */
  team: string;
  rank: number | null;
  tier: TeamTier;
  tierLabel: string;
  motivation: string;
  neededForTarget: number;
};

/** Jumlah minimal tiket on-time berturut-turut untuk mencapai SLA >= 95%. */
export function neededForSlaTarget(met: number, breached: number): number {
  const done = met + breached;
  if (!done || (met / done) * 100 >= SLA_TARGET) return 0;
  // (met + x) / (met + breached + x) >= 0.95  =>  x >= 19 * breached - met
  return Math.max(1, Math.ceil((SLA_TARGET * done - 100 * met) / (100 - SLA_TARGET)));
}

function classifyTeam(k: Kpi): { tier: TeamTier; tierLabel: string; motivation: string; neededForTarget: number } {
  const needed = neededForSlaTarget(k.met, k.breached);
  if (k.pct == null) {
    const active = k.running + k.paused;
    if (k.total > 0 && active === 0) {
      return {
        tier: "standby",
        tierLabel: "Support",
        motivation: `Membantu ${k.total} tiket. SLA dihitung di tim utama.`,
        neededForTarget: 0,
      };
    }
    return {
      tier: "standby",
      tierLabel: "Running",
      motivation: active > 0 ? `${active} tiket running` : "Belum ada tiket pada periode ini.",
      neededForTarget: 0,
    };
  }
  if (k.pct === 100) {
    return {
      tier: "elite",
      tierLabel: "100% tepat waktu",
      motivation: "Target tercapai.",
      neededForTarget: 0,
    };
  }
  if (k.pct >= SLA_TARGET) {
    return {
      tier: "target",
      tierLabel: "Target tercapai",
      motivation: "Target tercapai.",
      neededForTarget: 0,
    };
  }
  if (k.pct >= 85) {
    return {
      tier: "chase",
      tierLabel: "Di bawah target",
      motivation: `Perlu +${needed} tiket tepat waktu lagi.`,
      neededForTarget: needed,
    };
  }
  return {
    tier: "focus",
    tierLabel: "Di bawah target",
    motivation: `Perlu +${needed} tiket tepat waktu lagi.`,
    neededForTarget: needed,
  };
}

export function kpiByTeam(list: Incident[], now: number, extraTeams: Team[] = []): TeamKpi[] {
  const m = new Map<string, KpiAcc>();
  // Kode tim -> nama manusia (bila sudah didaftarkan di menu Teams).
  const names = new Map<string, string>();
  for (const t of extraTeams) {
    const code = (t.code ?? "").trim();
    if (!code) continue;
    names.set(code.toLowerCase(), (t.name ?? "").trim());
    // Tim terdaftar tetap muncul walau belum punya tiket (performa "Standby").
    if (!m.has(code)) m.set(code, emptyKpi());
  }
  for (const i of list) {
    const codes = splitTeamCodes(i.tim);
    const assigned = codes.length ? codes : ["Unassigned"];
    assigned.forEach((code, index) => {
      if (!m.has(code)) m.set(code, emptyKpi());
      // Tim pertama menanggung SLA. Tim support hanya tercatat sebagai tiket yang ditangani.
      addKpi(m.get(code)!, i, now, index > 0);
    });
  }
  const sorted = [...m.entries()]
    .map(([code, acc]) => {
      const k = finishKpi(acc);
      const name = names.get(code.toLowerCase()) ?? "";
      return { code, team: name || code, ...k, ...classifyTeam(k), rank: null as number | null };
    })
    .sort((a, b) => {
      const aHas = a.pct != null ? 1 : 0;
      const bHas = b.pct != null ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (a.pct != null && b.pct != null && Math.abs(b.pct - a.pct) > 0.01) return b.pct - a.pct;
      if (b.met !== a.met) return b.met - a.met;
      const aMttr = a.mttrSeconds ?? Number.POSITIVE_INFINITY;
      const bMttr = b.mttrSeconds ?? Number.POSITIVE_INFINITY;
      if (aMttr !== bMttr) return aMttr - bMttr;
      return b.total - a.total;
    });

  let rank = 1;
  for (const item of sorted) {
    if (item.pct != null && item.code !== "Unassigned") {
      item.rank = rank++;
    }
  }
  return sorted;
}

/** Ringkasan performa tim siap kirim ke grup WA. */
export function buildTeamAppreciationWA(t: TeamKpi, periodLabel: string, now: number): string {
  return [
    `REKAP SLA: TRIDENT JKT`,
    `Periode: ${periodLabel} (${fmtWIB(now)})`,
    `Tim: ${t.team}${t.team !== t.code ? ` (${t.code})` : ""}`,
    `SLA: ${pctText(t.pct)} (${t.tierLabel})`,
    `Tepat waktu: ${t.met} | Over SLA: ${t.breached} | MTTR: ${formatDurationShort(t.mttrSeconds)}`,
    t.neededForTarget > 0
      ? `Target ${SLA_TARGET}%: perlu +${t.neededForTarget} tiket tepat waktu.`
      : `Target ${SLA_TARGET}%: tercapai.`,
  ].join("\n");
}

/** Buat pesan follow-up siap tempel ke grup WhatsApp tim lapangan. */
export function buildFollowUpWA(i: Incident, now: number, teams: Team[] = []): string {
  const rem = signedRemaining(i, now);
  const deadline = i.openedAt + slaDurationSec(i) * 1000 + totalPausedSec(i, now) * 1000;
  const clean = (v: unknown) => {
    const s = String(v ?? "").trim();
    return !s || s === "-" ? "" : s;
  };
  const teamCodeRaw = clean(i.tim);
  const teamCodes = splitTeamCodes(teamCodeRaw);
  const pic = clean(i.pic);
  const notes = clean(i.notes ?? "");
  const hasProgress = i.actionItems.length > 0;
  const waitingRfo = !i.isResolved && i.restoredAt != null;
  const overSla = rem < 0;
  const critical = !i.isResolved && !i.isPaused && !waitingRfo && rem >= 0 && rem <= 3600;
  const activeRunning = !i.isResolved && !i.isPaused && !waitingRfo;

  const teamDisplay = teamCodes.length
    ? formatTeamDisplay(teamCodeRaw, teams)
    : "Belum ditentukan";
  const teamCode = teamCodes[0] ?? "";
  const picDisplay = pic || "-";
  const timPic = `${teamDisplay} / ${picDisplay}`;

  const site = clean(i.title) || "-";
  const loc = clean(i.location);
  const siteLine = loc ? `${site} (${loc})` : site;
  const devRaw = clean(i.device);
  const port = clean(i.portPon);
  // Ambil device saja agar mudah dibaca. Jika device ikut memuat port/pon panjang, potong di penanda port.
  const dev = devRaw
    ? devRaw.replace(/\s+(?:port|pon|interface)\s*[: ]\s*\S.*$/i, "").replace(/\s+(?:ge|gi|te|xe|eth|fa|gpon|epon)\s*\d.*$/i, "").trim() || devRaw
    : "";
  const shortPort = port && port.length <= 24 && !/[•\n,;|]/.test(port) ? port : "";
  const deviceLine = dev || shortPort || "-";

  const holdTotal = formatDurationShort(totalPausedSec(i, now));
  const holdReason = clean(i.holdReason);
  const holdLine = i.isPaused || totalPausedSec(i, now) > 0
    ? `${holdReason || "Hold"} (${holdTotal}${i.pauseStartedAt != null ? `, mulai ${fmtWIB(i.pauseStartedAt)}` : ""})`
    : "";

  const noteLine = overSla
    ? `Over SLA ${formatDurationShort(Math.abs(rem))}`
    : `Sisa ${formatDurationShort(Math.max(0, rem))}`;
  const deadlineLine = i.isResolved
    ? `Selesai ${i.resolvedAt != null ? fmtWIB(i.resolvedAt) : "-"} (deadline ${fmtWIB(deadline)})`
    : waitingRfo
      ? `${fmtWIB(deadline)} (link up ${i.restoredAt != null ? fmtWIB(i.restoredAt) : "-"})`
      : fmtWIB(deadline);

  // Pilih kondisi utama (prioritas tabrakan)
  let statusLabel = "RUNNING";
  let cta = "Mohon update progres berikutnya dan ETR penyelesaian.";

  const missingResolvedTime = i.isResolved && i.resolvedAt == null;
  const archivedUnresolved = i.isArchived && !i.isResolved;
  const holdSpecific = i.isPaused && holdReason && /akses|izin|material|pln|cuaca|customer|pelanggan|gedung|site|security|support|divisi|tim lain|jalur|tt\s*sc|stop\s*clock/i.test(holdReason);
  const reopened = Number((i as any).reopenedCount ?? 0) > 0 || !!(i as any).reopenedAt;
  const needEscalation = /eskala|escalat|butuh bantuan|koordinasi|leader/i.test(`${i.status} ${notes} ${holdReason}`);
  const staleNoUpdate = activeRunning && !hasProgress && (now - i.createdAt) >= 60 * 60 * 1000;
  if (!teamCode && activeRunning && (critical || overSla)) {
    statusLabel = "PRIORITAS: Belum Ada Tim";
    cta = "Prioritas tinggi: belum ada tim dan sudah kritis atau over SLA. Mohon arahan Leader untuk penugasan dan ETA tim sekarang.";
  } else if (needEscalation && !i.isResolved) {
    statusLabel = "BUTUH ESKALASI";
    cta = "Perlu koordinasi leader atau area lain. Mohon arahan atau pendampingan tim sesuai kendala pada catatan di atas.";
  } else if (archivedUnresolved) {
    statusLabel = "ARCHIVED: Belum Done";
    cta = "Tercatat Archived, tetapi belum Done. Mohon info: duplikat (sebutkan tiket induk), sudah normal, atau perlu dibuka kembali?";
  } else if (missingResolvedTime) {
    statusLabel = "DONE: Jam Belum Lengkap";
    cta = "Terima kasih, layanan sudah normal. Mohon konfirmasi jam pasti link up dan selesai agar perhitungan SLA akurat.";
  } else if (waitingRfo && i.isPaused && overSla) {
    statusLabel = "WAITING RFO + HOLD: OVER SLA";
    cta = "Terima kasih, link sudah up. Karena tiket berstatus Over SLA dan masih dalam hold, mohon kirim RFO singkat, konfirmasi status hold, dan jadwal close atau perapian.";
  } else if (waitingRfo && i.isPaused) {
    statusLabel = "WAITING RFO + HOLD";
    cta = "Terima kasih, link sudah up. Terkait hold kelengkapan atau perapian, mohon jadwal lanjutan dan kapan RFO dapat dikirim.";
  } else if (waitingRfo && overSla) {
    statusLabel = "WAITING RFO: OVER SLA";
    cta = "Terima kasih, link sudah up. Karena tiket berstatus Over SLA, mohon segera kirim RFO singkat dan laporan close agar tiket dapat ditutup dan tercatat.";
  } else if (i.isResolved && overSla) {
    statusLabel = "DONE: Over SLA";
    cta = "Terima kasih, layanan sudah tuntas. Mohon catatan singkat kendala utama, atau info jika ada hold yang belum tercatat.";
  } else if (i.isPaused && overSla) {
    statusLabel = "HOLD: Over SLA Awal";
    cta = "Status HOLD, tetapi tiket sudah berstatus Over SLA sejak awal. Mohon validasi jam mulai hold dan estimasi pasti kapan bisa dilanjutkan.";
  } else if (overSla && activeRunning) {
    statusLabel = "OVER SLA";
    cta = "Tiket berstatus Over SLA. Fokus pemulihan terlebih dahulu. Mohon info progres terakhir, kendala utama, dan ETR yang realistis.";
  } else if (waitingRfo) {
    statusLabel = "WAITING RFO (Link Up)";
    cta = "Terima kasih, link sudah up. Mohon kirim RFO singkat dan laporan close agar tiket dapat segera ditutup.";
  } else if (i.isPaused) {
    statusLabel = holdSpecific ? `HOLD: ${holdReason}` : "HOLD";
    cta = "Mohon update status kendala hold dan perkiraan kapan pengerjaan dapat dilanjutkan (resume). Jika perlu bantuan, mohon info.";
  } else if (i.isResolved && rem >= 0) {
    // close SLA; minta bukti/RFO jika belum ada jejak jelas
    const hasProof = /rfo|report|bukti|close|selesai|up normal/i.test(`${notes} ${i.actionItems.join(" ")} ${i.complaints.join(" ")}`);
    if (!hasProof && (i.actionItems.length === 0 && !notes)) {
      statusLabel = "DONE: Kurang Bukti/RFO";
      cta = "Terima kasih, pekerjaan selesai sesuai SLA. Mohon lengkapi bukti atau RFO yang masih kurang agar penutupan tiket tertata rapi.";
    } else {
      statusLabel = "DONE: Sesuai SLA";
      cta = "Tiket resmi ditutup sesuai SLA. Terima kasih atas respons cepat dan kolaborasinya.";
    }
  } else if (reopened && activeRunning) {
    statusLabel = "REOPEN";
    cta = "Tiket dibuka kembali karena gejala berulang. Mohon pemeriksaan menyeluruh pada titik sebelumnya hingga tuntas, beserta ETR.";
  } else if (!teamCode && activeRunning) {
    statusLabel = "RUNNING: Belum Ada Tim";
    cta = "Tiket belum memiliki tim atau PIC. Mohon bantu penunjukan tim yang tersedia di area terdekat.";
  } else if (critical) {
    statusLabel = "KRITIS: Sisa ≤ 1 Jam";
    cta = "Sisa waktu SLA terbatas. Mohon progres terbaru, ETR pasti, dan kabari segera jika butuh bantuan.";
  } else if (staleNoUpdate) {
    statusLabel = "RUNNING: Perlu Update";
    cta = `Belum ada update sejak ${fmtWIB(i.createdAt)}. Mohon info posisi terkini dan apakah ada kendala di lapangan.`;
  } else if (activeRunning && !hasProgress) {
    statusLabel = "RUNNING: Belum Ada Update";
    cta = "Mohon konfirmasi tiket sudah diterima, status tim (persiapan, jalan, atau on-site), dan progres awal.";
  } else if (activeRunning && hasProgress) {
    statusLabel = "RUNNING";
    cta = "Terima kasih atas update-nya. Mohon lanjutkan info setelah tahap ini selesai, serta ETR jika ada perubahan.";
  } else if (activeRunning) {
    statusLabel = "RUNNING: Minta ETR";
    cta = "Untuk info ke pelanggan, mohon perkiraan ETR yang paling realistis (boleh rentang jam) sesuai kondisi lapangan.";
  }

  const address = i.address?.trim() || "-";
  const lastUpdate = hasProgress ? i.actionItems[i.actionItems.length - 1] : "Belum ada update";
  const timPicLine = [timPic === "—" ? "" : timPic].filter(Boolean).join("") || "-";

  const lines: string[] = [];
  lines.push(`*FU SLA: ${i.ticket}*`);
  lines.push(`Status: *${statusLabel}*`);
  lines.push("");
  lines.push(`• Site: ${siteLine}`);
  lines.push(`• Device: ${deviceLine}`);
  lines.push(`• Alamat: ${address}`);
  lines.push(`• Tim: ${timPicLine}${i.impact > 0 ? ` | Dampak: ${i.impact} user` : ""}`);
  lines.push(`• SLA: ${i.slaHours} jam (Dibuka ${fmtWIB(i.openedAt)})`);
  lines.push(`• Deadline: ${deadlineLine}`);
  lines.push(`• Hold: ${holdLine || "-"}`);
  lines.push(`• Waktu SLA: ${noteLine}`);
  lines.push(`• Update: ${lastUpdate}`);
  if (i.actionItems.length > 1) lines.push(`  (+${i.actionItems.length - 1} update sebelumnya)`);
  if (notes) lines.push(`• Catatan: ${notes}`);
  lines.push("");
  lines.push(cta);
  return lines.join("\n");
}

/** Buat ringkasan rekap KPI siap kirim ke WhatsApp koordinator/manajemen. */
export function buildKpiRecapWA(
  all: Kpi,
  teams: TeamKpi[],
  periodLabel: string,
  now: number,
): string {
  const neededArea = neededForSlaTarget(all.met, all.breached);
  const status =
    all.pct == null
      ? "belum ada tiket selesai"
      : all.pct >= SLA_TARGET
        ? "target tercapai"
        : `perlu +${neededArea} tiket tepat waktu`;

  const lines = [
    `REKAP SLA: TRIDENT JKT`,
    `Periode: ${periodLabel}`,
    `Diperbarui: ${fmtWIB(now)}`,
    `Area: Jakarta Raya (JKT)`,
    `SLA: ${pctText(all.pct)} (${status})`,
    `MTTR: ${formatDurationShort(all.mttrSeconds)}`,
    `Tiket: ${all.total} total | ${all.met} tepat waktu | ${all.breached} over SLA | ${all.running} running | ${all.paused} hold`,
  ];
  if (teams.length) {
    lines.push("", "Per tim:");
    for (const t of teams) {
      lines.push(
        `${t.team}: ${pctText(t.pct)} (${t.met} tepat waktu, ${t.breached} over SLA, MTTR ${formatDurationShort(t.mttrSeconds)})`,
      );
    }
  }
  return lines.join("\n");
}

function csvCell(v: string | number | boolean | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Generate file CSV (UTF-8 BOM agar rapi dibuka di Excel). */
export function incidentsToCsv(list: Incident[], now: number): string {
  const header = [
    "Ticket",
    "Secondary ticket",
    "Type",
    "Site / Title",
    "Location",
    "Device",
    "Port/PON",
    "Impact (users)",
    "PIC",
    "Area",
    "Team",
    "Input by",
    "Last updated by",
    "Open (WIB)",
    "Closed (WIB)",
    "SLA (hours)",
    "Hold time (min)",
    "MTTR (min)",
    "Status",
    "SLA status",
    "Hold reason",
    "Archived",
    "Notes",
  ];
  const rows = list.map((i) => {
    const rem = signedRemaining(i, now);
    const slaStatus = i.isResolved
      ? rem >= 0
        ? "WITHIN SLA"
        : "OVER SLA"
      : isOverdue(i, now)
        ? "OVER SLA"
        : i.isPaused
          ? "HOLD"
          : "RUNNING";
    const dur = repairDurationSec(i);
    const holdMin = Math.round(totalPausedSec(i, now) / 60);
    return [
      i.ticket,
      i.secondaryTicket,
      i.kind,
      i.title,
      i.location,
      i.device,
      i.portPon,
      i.impact,
      i.pic,
      i.areaId?.toUpperCase() ?? "",
      i.tim,
      i.createdByName ?? "",
      i.updatedByName ?? "",
      fmtWIBFull(i.openedAt),
      i.resolvedAt ? fmtWIBFull(i.resolvedAt) : "",
      i.slaHours,
      holdMin,
      dur != null ? Math.round(dur / 60) : "",
      i.status,
      slaStatus,
      i.holdReason ?? "",
      i.isArchived ? "Yes" : "No",
      i.notes ?? "",
    ].map(csvCell).join(",");
  });
  return "\uFEFF" + [header.map(csvCell).join(","), ...rows].join("\r\n");
}

export function toMapsLink(address: string, location: string): string | null {
  const q = (address || (location !== "-" ? location : "")).trim();
  if (!q) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function toWaLink(contact: string): string | null {
  const digits = contact.replace(/\D/g, "");
  if (digits.length < 8) return null;
  const intl = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

/** Label status ringkas tiket untuk tampilan daftar/panel tim. */
export function ticketStatus(i: Incident): "Archived" | "Done" | "Hold" | "Waiting RFO" | "Running" {
  if (i.isArchived) return "Archived";
  if (i.isResolved) return "Done";
  if (i.isPaused) return "Hold";
  if (i.restoredAt != null) return "Waiting RFO";
  return "Running";
}

const pctFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** Format persentase SLA (mis. "95,5%", "100%", "0%", atau "—"). */
export function pctText(value: number | null): string {
  if (value == null) return "—";
  if (value === 100 || value === 0) return `${value}%`;
  return `${pctFormatter.format(value)}%`;
}
