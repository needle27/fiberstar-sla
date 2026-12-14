import type { Team } from "./types";

/** ID tim baru; aman di browser maupun server (Node tanpa crypto global). */
export function newTeamId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Lengkapi field tim dari data lama / cache supaya UI tidak error. */
export function normalizeTeam(input: Team): Team {
  const t = { ...input };
  if (!t.id) t.id = newTeamId();
  t.name = (t.name ?? "").trim();
  t.members = t.members ?? "";
  t.area = t.area ?? "";
  t.isActive = t.isActive !== false;
  if (!Number.isFinite(t.createdAt)) t.createdAt = Date.now();
  if (!Number.isFinite(t.updatedAt)) t.updatedAt = t.createdAt;
  return t;
}

/** Nama tim aktif, tanpa duplikat (tidak peka huruf besar/kecil). */
export function activeTeamNames(teams: Team[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of teams) {
    const name = t.name.trim();
    const key = name.toLowerCase();
    if (!name || t.isActive === false || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b));
}
