import { promises as fs } from "fs";
import path from "path";
import { getRedis, hasRedis } from "./redis";
import { normalizeIncident } from "./sla";
import type { Incident } from "./types";

// Jika Upstash Redis belum dikonfigurasi (dev lokal), pakai file .data/incidents.json.
const KEY = "fiberstar:incidents";
const file = path.join(process.cwd(), ".data", "incidents.json");

async function readFile(): Promise<Incident[]> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return [];
  }
}

async function writeFile(list: Incident[]) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(list));
}

function parseItem(v: unknown): Incident | null {
  if (!v) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as Incident;
    } catch {
      return null;
    }
  }
  return v as Incident;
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
  if (!hasRedis()) return (await readFile()).map(normalizeIncident).map(stripRaw);
  const map = await getRedis().hgetall<Record<string, unknown>>(KEY);
  if (!map) return [];
  return Object.values(map)
    .map(parseItem)
    .filter((i): i is Incident => i !== null)
    .map(normalizeIncident)
    .map(stripRaw);
}

export async function upsertIncidents(items: Incident[]) {
  if (!items.length) return;
  if (!hasRedis()) {
    const map = new Map((await readFile()).map((i) => [i.id, i]));
    items.forEach((i) => map.set(i.id, withRaw(i, map.get(i.id))));
    return writeFile([...map.values()]);
  }
  const prev = await Promise.all(
    items.map((i) => (i.rawText ? null : getRedis().hget(KEY, String(i.id)).then(parseItem))),
  );
  const record: Record<string, Incident> = {};
  items.forEach((i, k) => {
    record[String(i.id)] = withRaw(i, prev[k]);
  });
  await getRedis().hset(KEY, record);
}

export async function deleteIncidents(ids: string[]) {
  if (!ids.length) return;
  if (!hasRedis()) return writeFile((await readFile()).filter((i) => !ids.includes(i.id)));
  await getRedis().hdel(KEY, ...ids);
}
