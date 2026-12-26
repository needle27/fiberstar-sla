import type { Incident } from "./types";

/** Normalisasi nomor tiket/INC untuk pencocokan global (sama dengan aturan di lib/sla.ts). */
const ticketKey = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, "").toUpperCase();
const realTicket = (v: unknown) => {
  const k = ticketKey(v);
  return k && k !== "-" ? k : "";
};

function isFilled(v: string | undefined | null) {
  return !!v && v !== "-";
}

function appendUnique(target: string[], incoming: string[]): { next: string[]; changed: boolean } {
  const seen = new Set(target.map((s) => s.trim()));
  const additions = incoming.map((s) => s.trim()).filter((s) => s && !seen.has(s));
  if (!additions.length) return { next: target, changed: false };
  return { next: [...target, ...additions], changed: true };
}

/**
 * Gabung hasil parse WhatsApp ke data tersimpan TANPA menimpa perubahan manual.
 * Dipakai hanya oleh ingest otomatis; copas manual tetap memakai mergeIngest di lib/sla.ts.
 */
export function mergeIngestServer(
  existing: Incident[],
  parsed: Incident[],
  now: number,
  incomingAt: number,
): { list: Incident[]; touched: Incident[]; added: number; updated: number } {
  const list = [...existing];
  const touched: Incident[] = [];
  let added = 0;
  let updated = 0;

  for (const p of parsed) {
    const key = realTicket(p.ticket);
    const idx = key
      ? list.findIndex((e) => {
          if (realTicket(e.ticket) !== key) return false;
          return !e.areaId || !p.areaId || e.areaId === p.areaId;
        })
      : -1;

    if (idx < 0) {
      const item: Incident = { ...p, version: 1, createdAt: now, updatedAt: now };
      list.unshift(item);
      touched.push(item);
      added++;
      continue;
    }

    const e = { ...list[idx] };
    // Pesan lama tidak boleh memundurkan data yang sudah diperbarui pengguna.
    if (incomingAt < (e.updatedAt ?? 0)) continue;

    let changed = false;
    const fill = (field: "secondaryTicket" | "crt" | "location" | "address" | "device" | "portPon" | "contact" | "notes") => {
      const next = p[field];
      if (!isFilled(next) || isFilled(e[field])) return;
      (e as Record<string, unknown>)[field] = next;
      changed = true;
    };
    if (!isFilled(e.title) && p.title) { e.title = p.title; changed = true; }
    fill("secondaryTicket");
    fill("crt");
    fill("location");
    fill("address");
    fill("device");
    fill("portPon");
    fill("contact");
    fill("notes");
    if (p.impact > 0 && !e.impact) { e.impact = p.impact; changed = true; }
    if (p.openTimeSource === "Open Date/Time" && e.openTimeSource === "Waktu Paste") {
      e.openedAt = p.openedAt;
      e.openTimeSource = p.openTimeSource;
      changed = true;
    }

    const complaints = appendUnique(e.complaints ?? [], p.complaints ?? []);
    if (complaints.changed) { e.complaints = complaints.next; changed = true; }
    const actions = appendUnique(e.actionItems ?? [], p.actionItems ?? []);
    if (actions.changed) { e.actionItems = actions.next; changed = true; }

    // Audit teks asal tanpa duplikasi berulang dan tanpa pertumbuhan tak terbatas.
    if (p.rawText && !(e.rawText || "").includes(p.rawText)) {
      e.rawText = `${(e.rawText || "").slice(-60_000)}\n---\n${p.rawText}`.slice(-100_000);
      changed = true;
    }

    // Field yang dikelola manual tidak pernah ditimpa ingest:
    // areaId, tim, pic, status, isResolved, resolvedAt, restoredAt,
    // isPaused, pausedSeconds, pauseStartedAt, holdReason, holdHistory, isArchived, archivedAt, notes.
    if (!changed) continue;
    e.version = (e.version ?? 0) + 1;
    e.updatedAt = now;
    list[idx] = e;
    touched.push(e);
    updated++;
  }

  return { list, touched, added, updated };
}
