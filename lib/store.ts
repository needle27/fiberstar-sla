import { promises as fs } from "fs";
import path from "path";
import { getRedis, hasRedis } from "./redis";
import { normalizeIncident } from "./sla";
import { normalizeTeam } from "./teams";
import type { Incident, Team } from "./types";

// Jika Upstash Redis belum dikonfigurasi (dev lokal), pakai file .data/*.json.
const INC_KEY = "fiberstar:incidents";
const TEAM_KEY = "fiberstar:teams";
const incFile = path.join(process.cwd(), ".data", "incidents.json");
const teamFile = path.join(process.cwd(), ".data", "teams.json");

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

export async function upsertIncidents(items: Incident[]) {
  if (!items.length) return;
  if (!hasRedis()) {
    const map = new Map((await readFile<Incident>(incFile)).map((i) => [i.id, i]));
    items.forEach((i) => map.set(i.id, withRaw(i, map.get(i.id))));
    return writeFile(incFile, [...map.values()]);
  }
  const prev = await Promise.all(
    items.map((i) => (i.rawText ? null : getRedis().hget(INC_KEY, String(i.id)).then(parseItem<Incident>))),
  );
  const record: Record<string, Incident> = {};
  items.forEach((i, k) => {
    record[String(i.id)] = withRaw(i, prev[k]);
  });
  await getRedis().hset(INC_KEY, record);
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
