import { normalizeIncident } from "@/lib/sla";
import { normalizeTeam } from "@/lib/teams";
import type { Incident, Team } from "@/lib/types";

const CACHE_KEY = "fiberstar_sla_cache_v1";
const TEAM_CACHE_KEY = "fiberstar_teams_cache_v1";
const QUEUE_KEY = "trident_sla_queue_v1";
export const VIEW_KEY = "trident_sla_view_v1";
export const THEME_KEY = "trident_theme_v1";
export const ALERT_KEY = "trident_sla_alerts_v1";
export const PW_CHANGED_KEY = "fs_pw_changed";

export function readPref(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writePref(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* abaikan */ }
}

export function removeSessionPref(key: string) {
  try { sessionStorage.removeItem(key); } catch { /* abaikan */ }
}

export function readSessionPref(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

export type QueuedOp = { id: string; method: "POST" | "DELETE"; body: unknown; ts: number };

let activeStorageUserId = "";

export function setStorageUserId(userId: string) {
  activeStorageUserId = userId;
}

export function hasStorageUser() {
  return activeStorageUserId.length > 0;
}

function scopedKey(base: string) {
  return activeStorageUserId ? `${base}_${activeStorageUserId}` : null;
}

/** Baca JSON dari localStorage yang di-scope per user; mengembalikan `fallback` bila hilang/rusak. */
function readScopedJson<T>(base: string, fallback: T): T {
  try {
    const key = scopedKey(base);
    if (!key) return fallback;
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Tulis JSON ke localStorage yang di-scope per user; abaikan kuota/private mode. */
function writeScopedJson(base: string, value: unknown, removeWhenEmpty = false) {
  try {
    const key = scopedKey(base);
    if (!key) return;
    if (removeWhenEmpty && (Array.isArray(value) ? value.length === 0 : false)) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Ignore full/private browser storage.
  }
}

export function readIncidentCache(): Incident[] | null {
  const parsed = readScopedJson<unknown>(CACHE_KEY, null);
  return Array.isArray(parsed) ? (parsed as Incident[]).map(normalizeIncident) : null;
}

export function writeIncidentCache(items: Incident[]) {
  writeScopedJson(CACHE_KEY, items);
}

export function readTeamCache(): Team[] | null {
  const parsed = readScopedJson<unknown>(TEAM_CACHE_KEY, null);
  return Array.isArray(parsed) ? (parsed as Team[]).map(normalizeTeam) : null;
}

export function writeTeamCache(teams: Team[]) {
  writeScopedJson(TEAM_CACHE_KEY, teams);
}

export function readQueue(): QueuedOp[] {
  const parsed = readScopedJson<unknown>(QUEUE_KEY, []);
  return Array.isArray(parsed) ? (parsed as QueuedOp[]) : [];
}

export function writeQueue(queue: QueuedOp[]) {
  writeScopedJson(QUEUE_KEY, queue, true);
}
