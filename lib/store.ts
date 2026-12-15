import { promises as fs } from "fs";
import path from "path";
import { getRedis, hasRedis } from "./redis";
import { normalizeIncident } from "./sla";
import { normalizeTeam } from "./teams";
import { hashPassword, normalizeUser, sanitizeUsername } from "./users";
import type { Incident, Team, User } from "./types";

// Jika Upstash Redis belum dikonfigurasi (dev lokal), pakai file .data/*.json.
const INC_KEY = "fiberstar:incidents";
const TEAM_KEY = "fiberstar:teams";
const USER_KEY = "fiberstar:users";
const incFile = path.join(process.cwd(), ".data", "incidents.json");
const teamFile = path.join(process.cwd(), ".data", "teams.json");
const userFile = path.join(process.cwd(), ".data", "users.json");

async function readFile<T>(file: string): Promise<T[]> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return [];
  }
}

async function writeFile<T>(file: string, list: T[]) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(list));
}

function parseItem<T>(v: unknown): T | null {
  if (!v) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return null;
    }
  }
  return v as T;
}

// Teks WA asli tidak dikirim ke daftar (tidak dipakai di UI, hemat bandwidth); tetap tersimpan di server.
function stripRaw(i: Incident): Incident {
  return { ...i, rawText: "" };
}

// Klien yang memuat daftar tanpa teks asli mengirim rawText kosong; teks yang sudah tersimpan dipertahankan.
function withRaw(i: Incident, prev: Incident | null | undefined): Incident {
  return i.rawText || !prev?.rawText ? i : { ...i, rawText: prev.rawText };
}

export async function listIncidents(): Promise<Incident[]> {
  if (!hasRedis()) return (await readFile<Incident>(incFile)).map(normalizeIncident).map(stripRaw);
  const map = await getRedis().hgetall<Record<string, unknown>>(INC_KEY);
  if (!map) return [];
  return Object.values(map)
    .map(parseItem<Incident>)
    .filter((i): i is Incident => i !== null)
    .map(normalizeIncident)
    .map(stripRaw);
}

export async function upsertIncidents(items: Incident[]): Promise<{ conflicts: Incident[] }> {
  if (!items.length) return { conflicts: [] };
  const conflicts: Incident[] = [];
  if (!hasRedis()) {
    const map = new Map((await readFile<Incident>(incFile)).map((i) => [i.id, i]));
    items.forEach((i) => {
      const prev = map.get(i.id);
      // Tulis hanya jika versi kiriman lebih tinggi: mencegah dua perangkat saling menimpa.
      if (prev && typeof prev.version === "number" && prev.version > (i.version ?? 0)) {
        conflicts.push(prev);
        return;
      }
      map.set(i.id, withRaw(i, prev));
    });
    await writeFile(incFile, [...map.values()]);
    return { conflicts };
  }

  const stored = await Promise.all(
    items.map((i) =>
      getRedis()
        .hget(INC_KEY, String(i.id))
        .then(parseItem<Incident>)
        .catch(() => null),
    ),
  );

  const pending: Incident[] = [];
  items.forEach((i, k) => {
    const prev = stored[k];
    if (prev && typeof prev.version === "number" && prev.version > (i.version ?? 0)) {
      conflicts.push(prev);
      return;
    }
    pending.push(withRaw(i, prev));
  });

  if (pending.length) {
    const record: Record<string, Incident> = {};
    pending.forEach((i) => {
      record[String(i.id)] = i;
    });
    await getRedis().hset(INC_KEY, record);
  }
  return { conflicts };
}

export async function deleteIncidents(ids: string[]) {
  if (!ids.length) return;
  if (!hasRedis()) return writeFile(incFile, (await readFile<Incident>(incFile)).filter((i) => !ids.includes(i.id)));
  await getRedis().hdel(INC_KEY, ...ids);
}

export async function listTeams(): Promise<Team[]> {
  if (!hasRedis()) return (await readFile<Team>(teamFile)).map(normalizeTeam);
  const map = await getRedis().hgetall<Record<string, unknown>>(TEAM_KEY);
  if (!map) return [];
  return Object.values(map)
    .map(parseItem<Team>)
    .filter((t): t is Team => t !== null)
    .map(normalizeTeam);
}

export async function upsertTeams(items: Team[]) {
  if (!items.length) return;
  const list = items.map(normalizeTeam);
  if (!hasRedis()) {
    const map = new Map((await readFile<Team>(teamFile)).map((t) => [t.id, t]));
    list.forEach((t) => map.set(t.id, t));
    return writeFile(teamFile, [...map.values()]);
  }
  const record: Record<string, Team> = {};
  list.forEach((t) => {
    record[String(t.id)] = t;
  });
  await getRedis().hset(TEAM_KEY, record);
}

export async function deleteTeams(ids: string[]) {
  if (!ids.length) return;
  if (!hasRedis()) return writeFile(teamFile, (await readFile<Team>(teamFile)).filter((t) => !ids.includes(t.id)));
  await getRedis().hdel(TEAM_KEY, ...ids);
}

function stripUserPassword(u: User): User {
  return normalizeUser(u);
}

export async function listUsers(): Promise<User[]> {
  if (!hasRedis()) return (await readFile<User>(userFile)).map((u) => normalizeUser(u as Partial<User>));
  const map = await getRedis().hgetall<Record<string, unknown>>(USER_KEY);
  if (!map) return [];
  return Object.values(map)
    .map(parseItem<User>)
    .filter((u): u is User => u !== null)
    .map((u) => normalizeUser(u as Partial<User>));
}

export async function getUserByUsername(username: string): Promise<User | null> {
  const u = sanitizeUsername(username);
  if (!u) return null;
  const users = await listUsers();
  return users.find((x) => x.username === u) ?? null;
}

export async function getUserById(id: string): Promise<User | null> {
  const users = await listUsers();
  return users.find((x) => x.id === id) ?? null;
}

export async function upsertUsers(items: User[]) {
  if (!items.length) return;
  const list = items.map(normalizeUser);
  if (!hasRedis()) {
    const map = new Map((await readFile<User>(userFile)).map((u) => [u.id, normalizeUser(u as Partial<User>)] as [string, User]));
    list.forEach((u) => map.set(u.id, u));
    return writeFile(userFile, [...map.values()]);
  }
  const record: Record<string, User> = {};
  list.forEach((u) => {
    record[String(u.id)] = u;
  });
  await getRedis().hset(USER_KEY, record);
}

export async function deleteUsers(ids: string[]) {
  if (!ids.length) return;
  if (!hasRedis()) return writeFile(userFile, (await readFile<User>(userFile)).filter((u) => !ids.includes(u.id)));
  await getRedis().hdel(USER_KEY, ...ids);
}

export async function ensureBootstrapUsers() {
  const existing = await listUsers();
  if (existing.length) return existing;
  const now = Date.now();
  const adminPass = process.env.APP_PASSWORD || "admin123";
  const picPass = process.env.PIC_PASSWORD || adminPass;
  const leaderPass = process.env.LEADER_PASSWORD || adminPass;
  const seeded: User[] = [
    normalizeUser({
      id: "usr_superadmin",
      username: "superadmin",
      name: "Super Admin",
      role: "SUPER_ADMIN",
      area: "",
      active: true,
      passwordHash: hashPassword(adminPass),
      createdAt: now,
      updatedAt: now,
    }),
    normalizeUser({
      id: "usr_pic",
      username: "pic",
      name: "PIC Area",
      role: "PIC_AREA",
      area: "Area",
      active: true,
      passwordHash: hashPassword(picPass),
      createdAt: now,
      updatedAt: now,
    }),
    normalizeUser({
      id: "usr_leader",
      username: "leader",
      name: "Leader Area",
      role: "LEADER_AREA",
      area: "Area",
      active: true,
      passwordHash: hashPassword(leaderPass),
      createdAt: now,
      updatedAt: now,
    }),
  ];
  await upsertUsers(seeded);
  return seeded;
}
