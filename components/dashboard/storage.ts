import { normalizeIncident } from "@/lib/sla";
import { normalizeTeam } from "@/lib/teams";
import type { Incident, Team } from "@/lib/types";

const CACHE_KEY = "fiberstar_sla_cache_v1";
const TEAM_CACHE_KEY = "fiberstar_teams_cache_v1";
const QUEUE_KEY = "trident_sla_queue_v1";
export const VIEW_KEY = "trident_sla_view_v1";
export const THEME_KEY = "trident_theme_v1";
export const ALERT_KEY = "trident_sla_alerts_v1";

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

export function readIncidentCache(): Incident[] | null {
  try {
    const key = scopedKey(CACHE_KEY);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Incident[]).map(normalizeIncident) : null;
  } catch {
    return null;
  }
}

export function writeIncidentCache(items: Incident[]) {
  try {
    const key = scopedKey(CACHE_KEY);
    if (key) localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore full/private browser storage.
  }
}

export function readTeamCache(): Team[] | null {
  try {
    const key = scopedKey(TEAM_CACHE_KEY);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Team[]).map(normalizeTeam) : null;
  } catch {
    return null;
  }
}

export function writeTeamCache(teams: Team[]) {
  try {
    const key = scopedKey(TEAM_CACHE_KEY);
    if (key) localStorage.setItem(key, JSON.stringify(teams));
  } catch {
    // Ignore full/private browser storage.
  }
}

export function readQueue(): QueuedOp[] {
  try {
    const key = scopedKey(QUEUE_KEY);
    if (!key) return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedOp[]) : [];
  } catch {
    return [];
  }
}

export function writeQueue(queue: QueuedOp[]) {
  try {
    const key = scopedKey(QUEUE_KEY);
    if (!key) return;
    if (queue.length) localStorage.setItem(key, JSON.stringify(queue));
    else localStorage.removeItem(key);
  } catch {
    // Ignore full/private browser storage.
  }
}
