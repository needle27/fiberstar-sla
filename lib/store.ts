import { promises as fs } from "fs";
import path from "path";
import { getRedis, hasRedis } from "./redis";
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

export async function listIncidents(): Promise<Incident[]> {
  if (!hasRedis()) return readFile();
  const map = await getRedis().hgetall<Record<string, unknown>>(KEY);
  if (!map) return [];
  return Object.values(map)
    .map(parseItem)
    .filter((i): i is Incident => i !== null);
}

export async function upsertIncidents(items: Incident[]) {
  if (!items.length) return;
  if (!hasRedis()) {
    const map = new Map((await readFile()).map((i) => [i.id, i]));
    items.forEach((i) => map.set(i.id, i));
    return writeFile([...map.values()]);
  }
  const record: Record<string, Incident> = {};
  for (const i of items) {
    record[String(i.id)] = i;
  }
  await getRedis().hset(KEY, record);
}

export async function deleteIncidents(ids: string[]) {
  if (!ids.length) return;
  if (!hasRedis()) return writeFile((await readFile()).filter((i) => !ids.includes(i.id)));
  await getRedis().hdel(KEY, ...ids);
}
