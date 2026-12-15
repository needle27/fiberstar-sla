import { promises as fs } from "fs";
import path from "path";
import { getRedis, hasRedis, redisKey } from "./redis";
import { normalizeIncident } from "./sla";
import { normalizeTeam } from "./teams";
import { hashPassword, normalizeUser, sanitizeUsername } from "./users";
import type { Area, Incident, IncidentActivity, SessionUser, Team, User } from "./types";

// Jika Upstash Redis belum dikonfigurasi (dev lokal), pakai file .data/*.json.
const INC_KEY = redisKey("fiberstar:incidents");
const TEAM_KEY = redisKey("fiberstar:teams");
const USER_KEY = redisKey("fiberstar:users");
const AREA_KEY = redisKey("fiberstar:areas");
const incFile = path.join(process.cwd(), ".data", "incidents.json");
const teamFile = path.join(process.cwd(), ".data", "teams.json");
const userFile = path.join(process.cwd(), ".data", "users.json");
const areaFile = path.join(process.cwd(), ".data", "areas.json");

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

function auditedIncident(item: Incident, previous: Incident | null, actor?: SessionUser): Incident {
  if (!actor) return item;
  const at = Date.now();
  const changed = previous
    ? (Object.keys(item) as Array<keyof Incident>).filter((key) =>
        !["activity", "createdById", "createdByName", "updatedById", "updatedByName", "version", "updatedAt"].includes(key) &&
        JSON.stringify(item[key]) !== JSON.stringify(previous[key]))
    : [];
  const action = !previous
    ? "created"
    : item.isPaused !== previous.isPaused
      ? item.isPaused ? "held" : "resumed"
      : item.isResolved !== previous.isResolved
        ? item.isResolved ? "resolved" : "reopened"
        : item.isArchived !== previous.isArchived
          ? item.isArchived ? "archived" : "restored"
          : "updated";
  const labels: Partial<Record<keyof Incident, string>> = {
    title: "judul", ticket: "nomor tiket", tim: "tim", areaId: "area", location: "lokasi",
    address: "alamat", device: "perangkat", impact: "dampak", status: "status",
    slaHours: "target SLA", notes: "catatan", holdReason: "alasan hold",
  };
  const summary = !previous
    ? "TT/INC diinput"
    : action === "held" ? `Hold: ${item.holdReason || "tanpa alasan"}`
      : action === "resumed" ? "Hold dilanjutkan"
        : action === "resolved" ? "TT/INC diselesaikan"
          : action === "reopened" ? "TT/INC dibuka kembali"
            : action === "archived" ? "TT/INC diarsipkan"
              : action === "restored" ? "TT/INC dipulihkan dari arsip"
                : changed.length ? `Perubahan: ${changed.map((key) => labels[key] ?? String(key)).join(", ")}`
                  : "TT/INC diperbarui";
  const entry: IncidentActivity = {
    id: `${at}_${actor.id}`,
    actorId: actor.id,
    actorName: actor.name,
    action,
    summary,
    at,
  };
  return {
    ...item,
    createdById: previous ? previous.createdById || "legacy" : actor.id,
    createdByName: previous ? previous.createdByName || "Belum tercatat (data lama)" : actor.name,
    updatedById: actor.id,
    updatedByName: actor.name,
    activity: [...(previous?.activity ?? []), entry],
  };
}

export async function upsertIncidents(items: Incident[], actor?: SessionUser): Promise<{ conflicts: Incident[] }> {
  if (!items.length) return { conflicts: [] };
  const conflicts: Incident[] = [];
  if (!hasRedis()) {
    const map = new Map((await readFile<Incident>(incFile)).map((i) => [i.id, i]));
    items.forEach((incoming) => {
      const prev = map.get(incoming.id);
      const i = auditedIncident(incoming, prev ?? null, actor);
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
  items.forEach((incoming, k) => {
    const prev = stored[k];
    const i = auditedIncident(incoming, prev ?? null, actor);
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
  if (!hasRedis()) {
    const user = (await readFile<User>(userFile)).find((candidate) => candidate.id === id);
    return user ? normalizeUser(user as Partial<User>) : null;
  }
  const value = await getRedis().hget<unknown>(USER_KEY, id);
  const user = parseItem<User>(value);
  return user ? normalizeUser(user as Partial<User>) : null;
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

export async function listAreas(): Promise<Area[]> {
  if (!hasRedis()) return readFile<Area>(areaFile);
  const map = await getRedis().hgetall<Record<string, unknown>>(AREA_KEY);
  if (!map) return [];
  return Object.values(map).map(parseItem<Area>).filter((a): a is Area => a !== null);
}

export async function upsertAreas(items: Area[]) {
  if (!items.length) return;
  if (!hasRedis()) {
    const map = new Map((await readFile<Area>(areaFile)).map((a) => [a.id, a]));
    items.forEach((a) => map.set(a.id, a));
    return writeFile(areaFile, [...map.values()]);
  }
  const record: Record<string, Area> = {};
  items.forEach((a) => { record[a.id] = a; });
  await getRedis().hset(AREA_KEY, record);
}

export async function ensureBootstrapUsers() {
  const now = Date.now();
  const areas: Area[] = [
    { id: "jak1", code: "JAK1", name: "JAK1", active: true, createdAt: now, updatedAt: now },
    { id: "jak2", code: "JAK2", name: "JAK2", active: true, createdAt: now, updatedAt: now },
  ];
  const currentAreas = await listAreas();
  const knownAreaIds = new Set(currentAreas.map((a) => a.id));
  await upsertAreas(areas.filter((a) => !knownAreaIds.has(a.id)));

  const existing = await listUsers();
  const adminPassword = process.env.APP_PASSWORD;
  if (!existing.some((u) => u.username === "superadmin")) {
    if (!adminPassword) throw new Error("APP_PASSWORD is required to bootstrap the superuser account");
    await upsertUsers([normalizeUser({
      id: "usr_superadmin",
      username: "superadmin",
      name: "Superuser",
      role: "SUPER_ADMIN",
      areaIds: [],
      active: true,
      passwordHash: hashPassword(adminPassword),
      createdAt: now,
      updatedAt: now,
    })]);
  }

  // Retire the earlier generic demo accounts; named operational accounts below replace them.
  const oldDemoUsers = existing.filter((u) => ["pic", "leader"].includes(u.username) && u.active);
  if (oldDemoUsers.length) {
    await upsertUsers(oldDemoUsers.map((u) => ({ ...u, active: false, updatedAt: now })));
  }

  // Create requested named accounts in pending state. Superuser sets an individual password
  // and activates each account from User Management; no shared/default password is assigned.
  const roster: Array<{ name: string; username: string; role: User["role"]; areaIds: string[] }> = [
    ...["Randi", "Sam", "Eway", "Syarifuddin", "Eri", "Agiel"].map((name) => ({
      name, username: name.toLowerCase(), role: "PIC_AREA" as const, areaIds: ["jak1"],
    })),
    ...["Wahidin", "Deri", "Ilham"].map((name) => ({
      name, username: name.toLowerCase(), role: "PIC_AREA" as const, areaIds: ["jak2"],
    })),
    { name: "Zaenal Arifin", username: "zaenal.arifin", role: "LEADER_AREA", areaIds: ["jak1", "jak2"] },
    { name: "Aby Munir", username: "aby.munir", role: "LEADER_AREA", areaIds: ["jak1", "jak2"] },
  ];
  const currentUsers = await listUsers();
  const existingNames = new Set(currentUsers.map((u) => u.username));
  const pending = roster.filter((u) => !existingNames.has(u.username)).map((u) => normalizeUser({
    id: `usr_${u.username.replace(/[^a-z0-9]+/g, "_")}`,
    ...u,
    active: false,
    mustSetPassword: true,
    passwordHash: "",
    createdAt: now,
    updatedAt: now,
  }));
  if (pending.length) await upsertUsers(pending);
  return listUsers();
}
