import type { Incident, IncidentKind, OpenTimeSource } from "./types";
import { DEFAULT_SLA_HOURS } from "./sla";

// Parser teks tiket dari WhatsApp/dispatch.

const whatsappPrefix = /^\[\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}[,\s]+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\]\s*[^:\n]{1,40}:\s*/;
const blockStart = /^\[(?:INCIDENT\b|TSHOOT\b|TROUBLESHOOT\b|FISHBONE\b|GANGGUAN\b|TICKET\b)/i;
const incTicket = /\bINC\d{6,}(?:-\d+)?\b/i;
const tTicket = /\bT\d{4,}-\d{6}-\d{2}\b/i;
const crtRe = /\bCRT\d{6,}\b/i;
const incTimestamp = /^INC(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/i;
const tTicketDate = /^T\d{4,}-(\d{2})(\d{2})(\d{2})-\d{2}/i;
const isoDateTime = /(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})[T\s]+(\d{1,2})[:.](\d{2})(?::(\d{2}))?/;
const dmyDateTime = /(\d{1,2})[/\-](\d{1,2})[/\-](20\d{2})\s+(\d{1,2})[:.](\d{2})(?::(\d{2}))?/;
const dmyDateOnly = /^(\d{1,2})[/\-](\d{1,2})[/\-](20\d{2})\s*[;:]?$/;
const isoDateOnly = /^(20\d{2})[/\-](\d{1,2})[/\-](\d{1,2})\s*[;:]?$/;
const timelineEntry =
  /^(?:[•*\-–]\s*)?(\d{1,2})[:.](\d{2})(?::(\d{2}))?(?!\d)(?=\s|$|:|-)(?:\s*(?:WIB|WITA|WIT))?\s*(?:[:\-–]\s*)?(.+)?$/i;
const mention = /(?:^|\s)@~?([A-Za-z0-9][A-Za-z0-9 '._\-]{1,35}?)(?=\s+@|$|,|;|\n)/g;
const fishboneSite =
  /\bOLT\s+(?:(?:\d+\s*(?:(?:&|,|\/|\bDAN\b)\s*\d+\s*)*))?([A-Z][A-Z0-9\-_ ]{1,30}?)(?=\s+(?:PON|PORT|DOWN|UP|FLAP|LOS|INTERMITTENT|DEGRADASI)\b|$)/i;
const headerSuffix = /\s*\(\(([^)]+)\)\)\s*$/;
// Log berformat "09/12/2026 22:50 TT RELEASE"
const dmyLogLine = /^(\d{1,2})[/\-](\d{1,2})[/\-](20\d{2})\s+(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*(?:WIB|WITA|WIT)?\s*[:\-–]?\s*(.*)$/i;
// Baris tanggal-waktu berdiri sendiri, mis. "2026-12-10 00:41:04" (penanda output CLI)
const isoStamp = /^20\d{2}[/\-]\d{1,2}[/\-]\d{1,2}[T\s]+\d{1,2}:\d{2}(?::\d{2})?$/;
const closedMarker = /^[=\-*_~`(\s]*(?:CLOSED?|TT\s*CLOSED?|DONE|CLEAR|RESOLVED|SOLVED)[=\-*_~`)\s]*$/i;
const rfoHeading = /^[*_\s]*RFO[*_\s:]*$/i;
const closeLogText = /\b(?:tt\s*closed?|tiket\s*closed?|closed|clear|resolved|solved)\b/i;
// "done"/"selesai" hanya menandai penutupan bila berdiri sendiri ("Team done"),
// bukan frasa seperti "Team done kordinasi dengan user" yang hanya progres.
const doneOnlyText = /^(?:team|tiket|tt)?\s*(?:done|finish(?:ed)?|selesai|complete[d]?)\s*[.!]*$/i;
const explicitTtCloseRe = /\b(?:tt\s*(?:close[ds]?|closed|selesai|complete[d]?|done)|tiket\s*(?:close[ds]?|closed|selesai|complete[d]?|done)|close\s*tt)\b/i;
const closeJbText = /\bclose\s+(?:jb|joint)\b/i;
// "TT release" = tiket mulai (SLA dimulai). "link up" = link sudah up (SLA berhenti, tunggu RFO).
const ttReleaseRe = /\btt\s*re[lk]ease\b/i;
const linkUpRe = /\blink\s*up\b|\binfo\w*\s+link\s+up\b/i;
const linkUpPrefixRe = /^link\s*up\b\s*[:\-–]?\s*(.*)$/i;

type Ymd = { year: number; month: number; day: number };

const trim = (s: string) => s.trim();
const firstNonEmpty = (c: (string | null | undefined)[]) => {
  for (const x of c) {
    const t = x?.trim();
    if (t) return t;
  }
  return undefined;
};
const between = (n: number, a: number, b: number) => n >= a && n <= b;

function makeJakartaDate(y: number, mo: number, d: number, h: number, mi: number, s: number): number | null {
  if (!between(mo, 1, 12) || !between(d, 1, 31) || !between(h, 0, 23) || !between(mi, 0, 59) || !between(s, 0, 59))
    return null;
  return Date.UTC(y, mo - 1, d, h - 7, mi, s);
}

function jakartaParts(ts: number): Ymd {
  const d = new Date(ts + 7 * 3600_000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function normalize(raw: string) {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/\u200B/g, "")
    .replace(/\uFEFF/g, "");
}

const stripWA = (line: string) => line.replace(whatsappPrefix, "");
const extractFirstTicket = (t: string) => t.match(incTicket)?.[0] ?? t.match(tTicket)?.[0] ?? null;

function splitIntoBlocks(text: string): string[] {
  const lines = text.split("\n");
  const heads: number[] = [];
  lines.forEach((l, i) => {
    if (blockStart.test(stripWA(l.trim()))) heads.push(i);
  });

  if (heads.length >= 2) {
    return heads
      .map((s, k) => lines.slice(s, k + 1 < heads.length ? heads[k + 1] : lines.length).join("\n").trim())
      .filter(Boolean);
  }
  if (heads.length === 1) {
    const s = lines.slice(heads[0]).join("\n").trim();
    return s ? [s] : [];
  }
  const nonEmpty = lines.map(trim).filter(Boolean);
  if (nonEmpty.length >= 2 && nonEmpty.every((l) => !l.includes(":") && extractFirstTicket(l) && l.length <= 80))
    return nonEmpty;
  return [text];
}

function mapKey(key: string): string | null {
  switch (key) {
    case "open date/time": case "open date / time": case "open date": case "open time":
    case "start time": case "down time": case "waktu open": case "tanggal open": case "open":
      return "open_datetime";
    case "close date/time": case "close date / time": case "close date": case "close time":
    case "waktu close": case "waktu selesai": case "resolved time": case "closed at": case "close":
      return "close_datetime";
    case "device": case "ne": case "perangkat": return "device";
    case "olt": return "olt";
    case "port / pon": case "port/pon": case "pon": case "port": case "interface": return "port_pon";
    case "description": case "deskripsi": case "keterangan": case "issue": case "problem": return "description";
    case "impact": case "dampak": return "impact";
    case "ticket": case "tiket": case "no ticket": case "no tiket": case "ticket id": case "inc": return "ticket";
    case "status": return "status";
    case "nama": case "customer": case "site": case "pelanggan": return "nama";
    case "alamat": case "address": return "alamat";
    case "crt": case "cid": case "circuit id": return "crt";
    case "telp": case "telepon": case "phone": case "no telp": case "kontak": case "contact": return "telp";
    case "pic": case "handler": case "engineer": return "pic";
    case "tim": case "team": case "teknisi": return "tim";
    case "area": case "lokasi": case "location": case "region": case "wilayah": return "area";
    case "sla": return "sla";
    default: return null;
  }
}

function parseKeyValue(line: string): [string, string] | null {
  const ci = line.indexOf(":");
  if (ci < 0) return null;
  const key = line.slice(0, ci).trim().toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  const canon = mapKey(key);
  if (!canon) return null;
  return [canon, line.slice(ci + 1).trim()];
}

/** Key-value laporan lapangan yang boleh memakai * atau _ dan muncul setelah Action item. */
function parseReportKeyValue(line: string): [string, string] | null {
  const clean = line.replace(/[*_`]/g, "").trim();
  const ci = clean.indexOf(":");
  if (ci <= 0) return null;
  const key = clean.slice(0, ci).trim().toLowerCase().replace(/\s+/g, " ");
  if (!key) return null;
  return [key, clean.slice(ci + 1).trim()];
}

function parseDateOnlyLine(line: string): Ymd | null {
  let m = line.match(dmyDateOnly);
  if (m && between(+m[1], 1, 31) && between(+m[2], 1, 12)) return { year: +m[3], month: +m[2], day: +m[1] };
  m = line.match(isoDateOnly);
  if (m && between(+m[3], 1, 31) && between(+m[2], 1, 12)) return { year: +m[1], month: +m[2], day: +m[3] };
  return null;
}

function parseTimeline(line: string): [number, number, number, string] | null {
  const m = line.match(timelineEntry);
  if (!m) return null;
  const hh = +m[1], mm = +m[2], ss = m[3] ? +m[3] : 0;
  if (!between(hh, 0, 23) || !between(mm, 0, 59) || !between(ss, 0, 59)) return null;
  return [hh, mm, ss, (m[4] ?? "").trim()];
}

function dateFromTicket(text: string): Ymd | null {
  const t = text.match(tTicket)?.[0];
  if (!t) return null;
  const m = t.match(tTicketDate);
  if (m && between(+m[1], 1, 31) && between(+m[2], 1, 12)) return { year: 2000 + +m[3], month: +m[2], day: +m[1] };
  return null;
}

function dateFromInc(ticket: string): number | null {
  const m = ticket.match(incTimestamp);
  if (!m) return null;
  const [dd, mo, yy, hh, mi, ss] = m.slice(1).map(Number);
  return makeJakartaDate(2000 + yy, mo, dd, hh, mi, ss);
}

function parseExplicit(raw: string): number | null {
  let m = raw.match(isoDateTime);
  if (m) return makeJakartaDate(+m[1], +m[2], +m[3], +m[4], +m[5], m[6] ? +m[6] : 0);
  m = raw.match(dmyDateTime);
  if (m) return makeJakartaDate(+m[3], +m[2], +m[1], +m[4], +m[5], m[6] ? +m[6] : 0);
  return null;
}

function parseTickets(field: string, tshoot: string | null, block: string): [string, string] {
  const c: string[] = [];
  if (field) c.push(...field.split("/").map(trim).filter((x) => x && x !== "-" && x !== "–"));
  if (tshoot && !c.some((x) => x.toLowerCase() === tshoot.toLowerCase())) c.unshift(tshoot);
  if (!c.length) {
    const inc = block.match(incTicket)?.[0];
    if (inc) c.push(inc);
    const t = block.match(tTicket)?.[0];
    if (t && !c.some((x) => x.toLowerCase() === t.toLowerCase())) c.push(t);
  }
  return [c[0] ?? "-", c.length > 1 ? c.slice(1).join(" / ") : ""];
}

function buildPortPon(base: string | undefined, extra: string[]): string {
  const b = (base ?? "").trim();
  if (!extra.length) return b || "-";
  const grouped: string[] = [];
  for (let i = 0; i < extra.length; ) {
    const line = extra[i];
    if (line.startsWith(">")) {
      const dev = line.slice(1).trim();
      if (i + 1 < extra.length && !extra[i + 1].startsWith(">")) {
        grouped.push(`${dev} (${extra[i + 1]})`);
        i += 2;
      } else {
        grouped.push(dev);
        i++;
      }
    } else {
      grouped.push(line);
      i++;
    }
  }
  const joined = grouped.join(" • ");
  return !b || b === "-" || b === "–" ? joined : `${b} • ${joined}`;
}

function pickBestMention(ms: string[]): string | undefined {
  if (!ms.length) return undefined;
  for (let i = ms.length - 1; i >= 0; i--) {
    const l = ms[i].toLowerCase();
    if (l.startsWith("fs ") || l.includes("dispatcher") || l.includes("fop")) return ms[i];
  }
  return ms[ms.length - 1];
}

function contactName(contact: string): string | undefined {
  if (!contact) return undefined;
  const tokens = contact.split(/\s+/).filter(Boolean);
  let k = 0;
  while (k < tokens.length && /^[\d+\-()]+$/.test(tokens[k])) k++;
  return tokens.slice(k).join(" ").trim() || undefined;
}

function parseBlock(block: string, now: number): Incident | null {
  const lines = block.split("\n").map(stripWA);
  const first = lines.find((l) => l.trim());
  if (!first) return null;
  const headerLine = first.trim();
  const upper = headerLine.toUpperCase();

  let kind: IncidentKind;
  if (upper.includes("[TSHOOT") || upper.includes("[TROUBLESHOOT")) kind = "TSHOOT";
  else if (upper.includes("FISHBONE")) kind = "FISHBONE";
  else if (upper.startsWith("[INCIDENT")) kind = "INCIDENT";
  else kind = "TIKET";

  let headerTag: string | undefined;
  let headerTitle = "";
  const be = headerLine.indexOf("]");
  if (be >= 0) {
    let cleaned = headerLine.slice(be + 1).trim();
    if (/^[-–:]/.test(cleaned)) cleaned = cleaned.slice(1).trim();
    const tm = cleaned.match(headerSuffix);
    if (tm) {
      headerTag = tm[1].toUpperCase();
      cleaned = cleaned.replace(headerSuffix, "").trim();
    }
    headerTitle = cleaned;
  }

  const fields: Record<string, string> = {};
  const portExtra: string[] = [];
  const complaints: string[] = [];
  const actionItems: string[] = [];
  const losOnus = new Set<string>();
  let onuSummaryImpact = 0;
  let section: "header" | "complaints" | "diagnostics" | "actions" = "header";
  let lastKey: string | null = null;
  let tshootArea: string | null = null;
  let tshootTicket: string | null = null;
  let portStatus: string | null = null;
  let logDate: Ymd | null = null;
  let earliest: number | null = null;
  let latest: number | null = null;
  let explicitCloseLog: number | null = null;
  let ttReleaseAt: number | null = null;
  let linkUpAt: number | null = null;
  let bodyClosed = false;
  let inRfo = false;
  let rfoProblem = "";
  let rfoExplicit = "";
  let impactNote = "";
  const idTeamCodes: string[] = [];
  let selesaiExplicit: number | null = null;
  let selesaiTime: [number, number, number] | null = null;
  const mentions: string[] = [];
  let seenKV = false;
  const teamLines: string[] = [];

  const recordLogTs = (ts: number, msg: string) => {
    if (earliest === null || ts < earliest) earliest = ts;
    if (latest === null || ts > latest) latest = ts;
    if (ttReleaseRe.test(msg) && (ttReleaseAt === null || ts < ttReleaseAt)) ttReleaseAt = ts;
    if (linkUpRe.test(msg) && (linkUpAt === null || ts > linkUpAt)) linkUpAt = ts;
    if ((closeLogText.test(msg) || doneOnlyText.test(msg) || explicitTtCloseRe.test(msg)) && !closeJbText.test(msg)) {
      if (explicitCloseLog === null || ts > explicitCloseLog) explicitCloseLog = ts;
    }
  };

  lines.forEach((raw, idx) => {
    const t = raw.trim();
    if (!t) return;

    for (const m of t.matchAll(mention)) {
      const v = m[1].trim();
      if (v) mentions.push(v);
    }

    // Output CLI OLT: hitung ONU yang benar-benar LOS. ONU index dihitung sekali
    // meskipun barisnya muncul berulang dalam satu blok.
    const losOnu = t.match(/^(\d+(?:\/\d+){2}:\d+)\s+.*\bLOS\b/i);
    if (losOnu) losOnus.add(losOnu[1]);
    const onuSummary = t.match(/^ONU Number:\s*(\d+)\s*\/\s*(\d+)/i);
    if (onuSummary) {
      const online = parseInt(onuSummary[1], 10);
      const total = parseInt(onuSummary[2], 10);
      if (total > online) onuSummaryImpact += total - online;
    }

    const normalizedLine = t.replace(/[*_`]/g, "").trim();

    const reportKV = parseReportKeyValue(t);
    if (reportKV) {
      const [key, value] = reportKV;
      if (key === "rfo") {
        if (value) {
          rfoExplicit = value;
          return;
        }
      }
      if (key === "problem") {
        if (value) {
          if (section === "header" && !fields["description"]) fields["description"] = value;
          if (!rfoProblem) rfoProblem = value;
        }
        return;
      }
      if (key === "action" || key === "act") {
        if (value) actionItems.push(`ACTION: ${value}`);
        if (section !== "complaints") section = "actions";
        lastKey = null;
        return;
      }
      if (key === "impact") {
        if (value) {
          if (/\d/.test(value)) {
            if (!fields["impact"] || !/\d/.test(fields["impact"])) fields["impact"] = value;
          } else if (!impactNote) {
            impactNote = value;
          }
        }
        return;
      }
      if (key === "area") {
        if (value) fields["area"] = value;
        return;
      }
      if (key === "pic") {
        if (value && !fields["pic"]) fields["pic"] = value;
        return;
      }
      if (key === "id team") {
        const code = value.match(/\b[A-Z]{2,4}\d?-[A-Z]{2,4}\d?\b/i)?.[0];
        if (code) idTeamCodes.push(code.toUpperCase());
        return;
      }
      if (key === "selesai") {
        const ts = parseExplicit(value);
        if (ts !== null) {
          selesaiExplicit = ts;
        } else {
          const hm = value.match(/^(\d{1,2})\s*[:.]\s*(\d{1,2})(?:\s*[:.]\s*(\d{1,2}))?/);
          if (hm) {
            const hh = +hm[1], mi = +hm[2], ss = hm[3] ? +hm[3] : 0;
            if (between(hh, 0, 23) && between(mi, 0, 59) && between(ss, 0, 59)) selesaiTime = [hh, mi, ss];
          }
        }
        return;
      }
      if (key === "keterangan") {
        if (value && (value.includes("🆙") || /^(?:up|closed?|done|clear|selesai)\b/i.test(value))) {
          bodyClosed = true;
          return;
        }
        if (section === "header" && value && !fields["description"]) {
          fields["description"] = value;
          return;
        }
      }
    }

    const linkUpPrefix = normalizedLine.match(linkUpPrefixRe);
    if (linkUpPrefix) {
      const timestamp = parseExplicit(linkUpPrefix[1]);
      if (timestamp !== null && (linkUpAt === null || timestamp > linkUpAt)) linkUpAt = timestamp;
      if (section !== "complaints") section = "diagnostics";
      lastKey = null;
      return;
    }
    const explicitClose = normalizedLine.match(/^(?:(?:tt|tiket)\s*(?:close[ds]?|closed|selesai|complete[d]?|done)|close\s*tt)\b\s*(?:[:\-–]|dengan\b)?\s*(.*)$/i);
    if (explicitClose) {
      const detail = explicitClose[1].trim();
      actionItems.push(detail ? `TT close — ${detail}` : "TT close");
      bodyClosed = true;
      if (section !== "complaints") section = "actions";
      lastKey = null;
      return;
    }

    if (closedMarker.test(t)) {
      bodyClosed = true;
      return;
    }

    // "Last physical up time : yyyy-mm-dd hh:mm:ss UTC+07:00" = waktu link up (SLA berhenti).
    // Dicek sebelum blok RFO agar baris ini tidak terbuang saat berada di dalam bagian RFO.
    if (t.toLowerCase().startsWith("last physical up time")) {
      const up = parseExplicit(t.slice(t.indexOf(":") + 1));
      if (up !== null && (linkUpAt === null || up > linkUpAt)) linkUpAt = up;
      if (!inRfo) { section = "diagnostics"; lastKey = null; }
      return;
    }

    if (rfoHeading.test(t)) {
      inRfo = true;
      section = "diagnostics";
      lastKey = null;
      return;
    }

    // Deteksi KETERANGAN : 🆙 / UP / CLOSED (di mana saja setelah header) dan PROBLEM RFO
    if (inRfo || section === "diagnostics" || section === "actions") {
      const ci = t.indexOf(":");
      if (ci > 0) {
        const k = t.slice(0, ci).replace(/[*_]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
        const v = t.slice(ci + 1).replace(/[*_]/g, "").trim();
        if ((inRfo || section === "diagnostics") && k === "problem" && v && !rfoProblem) rfoProblem = v;
        if (k === "keterangan" && (v.includes("🆙") || /^(?:up|closed?|done|clear|selesai)\b/i.test(v))) {
          bodyClosed = true;
          return;
        }
      }
      // Di dalam RFO hanya Problem/Keterangan yang dipakai; judul bagian berikutnya menutup RFO.
      if (inRfo) {
        const h = t.replace(/[*_]/g, "").trim().toLowerCase();
        const head =
          /^(action (item|plan)|progress|update|list (user )?complaint)/.test(h) ||
          dmyLogLine.test(t) ||
          /^TEAM\s*:?\s*\S/.test(t);
        if (!head) return;
        inRfo = false;
        section = "header";
        lastKey = null;
      }
    }

    // Baris tim lapangan: "TEAM IRVAN ARDIANSYAH (J) JK1-FO1" / "TEAM:FAHIZAL JK2-FO3" / "TEAM SUPPORT : ..." (huruf kapital semua)
    // Satu tiket bisa punya lebih dari 1 tim (contoh: tim utama + team support).
    if (/^TEAM\s*:?\s*\S/.test(t) && t === t.toUpperCase()) {
      const cleaned = t.replace(/^TEAM\s*:?\s*/, "").trim();
      const hasCode = /\b[A-Z]{2,4}\d?-[A-Z]{2,4}\d?\b/.test(cleaned);
      if (cleaned && (hasCode || teamLines.length === 0)) teamLines.push(cleaned);
      return;
    }
    if (/^=+.*=+$/.test(t)) return;

    const heading = t.replace(/\*/g, "").trim().toLowerCase();
    const headingClean = heading.replace(/^[>\s]+/, "");
    if (headingClean.startsWith("impact lms") || headingClean.startsWith("list user complaint") || headingClean.startsWith("list complaint") || headingClean.startsWith("user complaint")) {
      section = "complaints"; lastKey = null; return;
    }
    if (
      heading.startsWith("action item") || heading.startsWith("action plan") || heading.startsWith("progress") ||
      heading === "update" || heading === "update :" || heading === "update:"
    ) {
      section = "actions"; lastKey = null; return;
    }
    const low = t.toLowerCase();
    if (low.startsWith("interface") && low.includes("description")) { section = "diagnostics"; lastKey = null; return; }
    if (low.startsWith("port") && low.includes("operate")) { section = "diagnostics"; lastKey = null; return; }

    if (isoStamp.test(t)) { section = "diagnostics"; lastKey = null; return; }
    const logM = t.match(dmyLogLine);
    if (logM && section !== "complaints") {
      section = "actions"; lastKey = null;
      const [d, mo, y, hh, mi] = [+logM[1], +logM[2], +logM[3], +logM[4], +logM[5]];
      const ss = logM[6] ? +logM[6] : 0;
      const built = makeJakartaDate(y, mo, d, hh, mi, ss);
      if (built !== null) {
        const p2 = (n: number) => String(n).padStart(2, "0");
        const msg = logM[7].trim();
        const disp = `${p2(d)}/${p2(mo)} ${p2(hh)}:${p2(mi)}`;
        actionItems.push(msg ? `${disp} — ${msg}` : disp);
        recordLogTs(built, msg);
        return;
      }
    }

    if (section !== "complaints") {
      const dmy = parseDateOnlyLine(t);
      if (dmy) { section = "actions"; lastKey = null; logDate = dmy; return; }
    }

    switch (section) {
      case "header": {
        const kv = parseKeyValue(t);
        if (kv) {
          seenKV = true;
          lastKey = kv[0];
          if (kv[1]) fields[kv[0]] = kv[1];
          else if (fields[kv[0]] === undefined) fields[kv[0]] = "";
          return;
        }
        if (lastKey === "port_pon") { portExtra.push(t); return; }
        if (kind === "TSHOOT" && idx > 0 && !seenKV) {
          if (low.startsWith("dear ") || low.startsWith("mohon ")) return;
          const tk = extractFirstTicket(t);
          if (tk) { if (!tshootTicket) tshootTicket = tk; }
          else if (!tshootArea && t.length <= 40 && !t.includes(":")) tshootArea = t;
        }
        return;
      }
      case "complaints": {
        // Hanya baris yang memuat nomor tiket / CRT yang dianggap komplain.
        if (tTicket.test(t) || crtRe.test(t)) {
          if (/^\d+\/\d+\/\d+\s+(enable|disable)/i.test(t)) return;
          const c = t.split("\t").map(trim).filter(Boolean).join(" • ");
          if (c) complaints.push(c);
          return;
        }
        // Field lain yang nyelip (PON, Telp, ...) disimpan tanpa menimpa yang sudah ada.
        const kv = parseKeyValue(t);
        if (kv && kv[0] !== "port_pon" && !fields[kv[0]] && kv[1]) fields[kv[0]] = kv[1];
        return;
      }
      case "diagnostics": {
        if (low.includes("down(") || (low.includes("enable") && low.includes(" down"))) portStatus = "DOWN";
        else if (low.includes("up(") && portStatus === null) portStatus = "UP";
        return;
      }
      case "actions": {
        const te = parseTimeline(t);
        if (te) {
          const [hh, mm, ss, msg] = te;
          const disp = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
          actionItems.push(msg ? `${disp} — ${msg}` : disp);
          const dp = logDate ?? dateFromTicket(tshootTicket ?? fields["ticket"] ?? block) ?? jakartaParts(now);
          const built = makeJakartaDate(dp.year, dp.month, dp.day, hh, mm, ss);
          if (built !== null) recordLogTs(built, msg);
        } else if (!/^[-=]+$/.test(t)) {
          actionItems.push(t);
        }
        return;
      }
    }
  });

  const [primary, secondary] = parseTickets(fields["ticket"] ?? "", tshootTicket, block);
  // Blok tanpa nomor tiket yang valid (INC... atau T....-......-..) bukan tiket: dibuang agar teks sembarangan tidak masuk.
  if (!incTicket.test(primary) && !tTicket.test(primary)) return null;
  const title =
    firstNonEmpty([fields["description"], fields["nama"], headerTitle, primary !== "-" ? primary : null, headerLine]) ??
    "Untitled incident";
  const device = firstNonEmpty([fields["device"], fields["olt"]]) ?? "-";
  const portPon = buildPortPon(fields["port_pon"], portExtra);
  const crt = firstNonEmpty([fields["crt"], block.match(crtRe)?.[0]]) ?? "";

  const siteFromTitle = (() => {
    const m = title.match(fishboneSite);
    return m?.[1]?.trim() || undefined;
  })();
  const siteFromDevice = device === "-" ? undefined : device.split("-").filter(Boolean).pop();
  const location = firstNonEmpty([fields["area"], tshootArea, siteFromTitle, siteFromDevice]) ?? "-";

  let impact: number;
  const im = fields["impact"]?.match(/(\d+)/);
  const onuLosImpact = losOnus.size || onuSummaryImpact;
  if (im) impact = parseInt(im[1], 10);
  else if (onuLosImpact > 0 || complaints.length) impact = Math.max(onuLosImpact, complaints.length);
  else impact = kind === "TSHOOT" ? 1 : 0;

  const rawContact = fields["telp"] ?? "";
  const contact = /\d/.test(rawContact) ? rawContact : ""; // abaikan "On coord", dll.
  // Baris TEAM memuat nama manusia + kode tim; kode dipakai sebagai foreign key (Tim),
  // nama manusia disimpan di PIC. Satu tiket bisa punya lebih dari 1 tim (dipisah koma).
  const normalizeTeamCodes = (value: string | undefined) => {
    const raw = String(value ?? "").trim();
    if (!raw || raw === "-") return [] as string[];
    const parts = raw.split(/[,;/|\n]+/).map((x) => x.trim()).filter(Boolean);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of parts) {
      const key = p.toLowerCase();
      if (!p || p === "-" || seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    return out;
  };
  const allTeamCodes = [
    ...teamLines.flatMap((line) => [...line.matchAll(/\b([A-Z]{2,4}\d?-[A-Z]{2,4}\d?)\b/g)].map((m) => m[1])),
    ...idTeamCodes,
  ].filter((v, i, a) => a.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);
  const firstTeamLine = teamLines[0];
  const teamName = firstTeamLine
    ? firstTeamLine
        .replace(/\b([A-Z]{2,4}\d?-[A-Z]{2,4}\d?)\b/g, " ")
        .replace(/\(.*$/, "")
        .replace(/^(?:SUPPORT|BACKUP|BANTUAN)\s*:?\s*/i, "")
        .replace(/[;,/|]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    : undefined;
  const pic = firstNonEmpty([fields["pic"], teamName, pickBestMention(mentions), contactName(contact)]) ?? "-";
  const timCodes = normalizeTeamCodes(fields["tim"]);
  const tim = (timCodes.length ? timCodes : allTeamCodes).length
    ? (timCodes.length ? timCodes : allTeamCodes).join(", ")
    : (teamLines.length ? teamLines.join(", ") : "-");

  let status = firstNonEmpty([fields["status"], portStatus, headerTag])?.toUpperCase() ?? "DOWN";
  if (status === "OPEN" && portStatus === "DOWN") status = "DOWN";
  // Hanya close/closed yang menyelesaikan tiket. Link up (UP) hanya menghentikan SLA: menunggu RFO.
  const isResolved =
    bodyClosed ||
    explicitCloseLog !== null ||
    ["CLOSED", "CLOSE", "RESOLVED", "SOLVED", "CLEAR", "DONE"].includes(status) ||
    headerTag === "CLOSED";
  if (bodyClosed) status = "CLOSED";

  // "TT release" = mulai tiket (SLA dihitung dari sini). Baris ini ada di log, jadi pakai waktu log pertama.
  let openedAt: number;
  let src: OpenTimeSource;
  const explicit = fields["open_datetime"] ? parseExplicit(fields["open_datetime"]) : null;
  const fromInc = dateFromInc(primary);
  if (explicit !== null) { openedAt = explicit; src = "Open Date/Time"; }
  else if (ttReleaseAt !== null) { openedAt = ttReleaseAt; src = "TT Release"; }
  else if (earliest !== null) { openedAt = earliest; src = "Log Awal"; }
  else if (fromInc !== null) { openedAt = fromInc; src = "ID Tiket"; }
  else { openedAt = now; src = "Waktu Paste"; }

  const explicitClose = fields["close_datetime"] ? parseExplicit(fields["close_datetime"]) : null;
  let selesaiAt: number | null = selesaiExplicit;
  if (selesaiAt === null && selesaiTime) {
    const dp = jakartaParts(openedAt);
    let built = makeJakartaDate(dp.year, dp.month, dp.day, selesaiTime[0], selesaiTime[1], selesaiTime[2]);
    if (built !== null && built < openedAt) built += 86_400_000;
    selesaiAt = built;
  }
  let resolvedAt: number | null = null;
  if (isResolved) {
    if (explicitClose !== null) resolvedAt = explicitClose;
    else if (explicitCloseLog !== null && explicitCloseLog >= openedAt) resolvedAt = explicitCloseLog;
    else if (selesaiAt !== null && selesaiAt >= openedAt) resolvedAt = selesaiAt;
    else if (linkUpAt !== null && linkUpAt >= openedAt) resolvedAt = linkUpAt;
    else if (latest !== null && latest >= openedAt) resolvedAt = latest;
    else resolvedAt = now;
  }
  // Link up menyimpan waktu SLA berhenti. Bila tiket sudah close, resolvedAt
  // tetap menjadi tanggal administrasi, sedangkan SLA memakai restoredAt.
  const restoredAt = linkUpAt !== null && linkUpAt >= openedAt ? linkUpAt : null;

  const slaM = fields["sla"]?.match(/(\d+)/);
  const slaN = slaM ? parseFloat(slaM[1]) : NaN;
  const slaHours = slaN > 0 && slaN <= 168 ? slaN : DEFAULT_SLA_HOURS;
  const rfoValue = rfoExplicit || rfoProblem;
  const noteParts: string[] = [];
  if (rfoValue) noteParts.push(`RFO: ${rfoValue}`);
  if (impactNote) noteParts.push(`Catatan: ${impactNote}`);

  return {
    id: crypto.randomUUID(),
    kind,
    title,
    ticket: primary,
    secondaryTicket: secondary,
    crt,
    location,
    address: fields["alamat"] ?? "",
    device,
    portPon,
    impact,
    pic,
    tim,
    contact,
    openedAt,
    openTimeSource: src,
    slaHours,
    status,
    complaints,
    actionItems,
    rawText: block,
    isPaused: false,
    pausedSeconds: 0,
    pauseStartedAt: null,
    isResolved,
    resolvedAt,
    restoredAt,
    notes: noteParts.join("\n"),
    createdAt: now,
    updatedAt: now,
  };
}

export function parseAll(raw: string, now = Date.now()): Incident[] {
  const text = normalize(raw).trim();
  if (!text) return [];
  return splitIntoBlocks(text)
    .map((b) => parseBlock(b, now))
    .filter((x): x is Incident => x !== null);
}
