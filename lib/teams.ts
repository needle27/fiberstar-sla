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
  // Tim bersifat global: tidak terkait area.
  t.areaId = undefined;
  t.area = "";
  t.isActive = t.isActive !== false;
  if (!Number.isFinite(t.createdAt)) t.createdAt = Date.now();
  if (!Number.isFinite(t.updatedAt)) t.updatedAt = t.createdAt;
  return t;
}

/** Kode tim bisa lebih dari satu, dipisah koma/koma-titik/slash. */
export function splitTeamCodes(value: string | undefined | null): string[] {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "-") return [];
  const parts = raw.split(/[,;/|\n]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (!p || p === "-" || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}

export function joinTeamCodes(codes: string[]): string {
  const clean = splitTeamCodes(codes.join(","));
  return clean.length ? clean.join(", ") : "-";
}

/** Nama tampilan tim: nama manusia bila ada, kalau tidak kodenya. */
export const teamLabel = (t: Team) => (t.name.trim() || t.code.trim());

const EXCLUDED_PERFORMANCE_TEAM = /(?:^|[^A-Z0-9])(?:IN[\s_-]?HOUSE|BGR|TSEL)(?=$|[^A-Z0-9])/;

/** Sorotan performa hanya untuk tim Jakarta berkode JK/JKT, bukan Inhouse, BGR, atau TSEL. */
export function isJakartaPerformanceTeam(code: string, name = "") {
  const normalizedCode = code.trim().toUpperCase();
  if (!/^JKT?(?=$|[^A-Z])/.test(normalizedCode)) return false;
  return !EXCLUDED_PERFORMANCE_TEAM.test(`${normalizedCode} ${name}`.toUpperCase());
}

/** Peta kode tim (lowercase, trimmed) -> Team untuk lookup O(1). */
export function buildTeamMap(teams: Team[]): ReadonlyMap<string, Team> {
  const map = new Map<string, Team>();
  for (const t of teams) {
    const key = t.code.trim().toLowerCase();
    if (key && !map.has(key)) map.set(key, t);
  }
  return map;
}

export function formatTeamDisplay(
  value: string | undefined | null,
  teams: Team[] | ReadonlyMap<string, Team>,
): string {
  const codes = splitTeamCodes(value);
  if (!codes.length) return "—";
  const isMap = !Array.isArray(teams);
  return codes.map((code) => {
    const key = code.toLowerCase();
    const match = isMap
      ? teams.get(key)
      : teams.find((t) => t.code.trim().toLowerCase() === key);
    if (!match) return code;
    const name = teamLabel(match).trim();
    return name && name.toLowerCase() !== key ? `${name} (${code})` : code;
  }).join(", ");
}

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
    const codes = splitTeamCodes(i.tim);
    for (const code of codes) {
      const key = code.toLowerCase();
      if (!code || key === "-" || known.has(key)) continue;
      known.add(key);
      out.push({
        id: newTeamId(),
        code,
        name: "",
        members: "",
        area: "",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  return out;
}
