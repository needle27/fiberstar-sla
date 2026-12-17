import type { Incident, Team } from "./types";

/** ID tim baru; aman di browser maupun server (Node tanpa crypto global). */
export function newTeamId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/** Lengkapi field tim dari data lama / cache supaya UI tidak error. */
export function normalizeTeam(input: Team): Team {
  const t = { ...input } as Team;
  if (!t.id) t.id = newTeamId();
  const rawCode = (t.code ?? "").trim();
  const rawName = (t.name ?? "").trim();
  if (rawCode) {
    t.code = rawCode;
    t.name = rawName === rawCode ? "" : rawName;
  } else {
    // Data lama hanya punya name; anggap itu kode tim.
    t.code = rawName;
    t.name = "";
  }
  t.members = t.members ?? "";
  t.area = t.area ?? "";
  if (!t.areaId) {
    const areaCode = t.area.trim().toUpperCase();
    if (areaCode === "JAK1") t.areaId = "jak1";
    if (areaCode === "JAK2") t.areaId = "jak2";
    if (areaCode === "ALL" || areaCode === "ALL AREA" || areaCode === "SEMUA AREA") t.areaId = "all";
  }
  if ((t.areaId || "").toLowerCase() === "all") {
    t.areaId = "all";
    if (!t.area) t.area = "ALL";
  }
  t.isActive = t.isActive !== false;
  if (!Number.isFinite(t.createdAt)) t.createdAt = Date.now();
  if (!Number.isFinite(t.updatedAt)) t.updatedAt = t.createdAt;
  return t;
}

/** Nama tampilan tim: nama manusia bila ada, kalau tidak kodenya. */
export const teamLabel = (t: Team) => (t.name.trim() || t.code.trim());

/** Tim aktif, tanpa duplikat kode (tidak peka huruf besar/kecil). */
export function activeTeams(teams: Team[]): Team[] {
  const seen = new Set<string>();
  const out: Team[] = [];
  for (const t of teams) {
    const code = t.code.trim();
    const key = code.toLowerCase();
    if (!code || t.isActive === false || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.sort((a, b) => teamLabel(a).localeCompare(teamLabel(b)));
}

/**
 * Kode tim yang dipakai tiket tapi belum terdaftar ikut masuk daftar tim,
 * supaya semua tim yang ada di lapangan bisa dirapikan lewat menu Teams.
 */
export function teamsFromTickets(incidents: Incident[], teams: Team[]): Team[] {
  const known = new Set(teams.map((t) => t.code.trim().toLowerCase()).filter(Boolean));
  const out = [...teams];
  const now = Date.now();
  for (const i of incidents) {
    const code = (i.tim ?? "").trim();
    if (!code || code === "-") continue;
    const key = code.toLowerCase();
    if (known.has(key)) continue;
    known.add(key);
    out.push({
      id: newTeamId(),
      code,
      name: "",
      members: "",
      area: "",
      areaId: i.areaId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  }
  return out;
}
