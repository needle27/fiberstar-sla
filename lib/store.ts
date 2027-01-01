import { promises as fs } from "fs";
import path from "path";
import { assertServerOnlyStorageConfig, dataNamespace, storageBackend } from "./backend";
import { query, withTransaction } from "./postgres";
import { getRedis, hasRedis, redisKey } from "./redis";
import { DEFAULT_SLA_HOURS, normalizeIncident } from "./sla";
import { normalizeTeam } from "./teams";
import { hashPassword, normalizeUser, sanitizeUsername } from "./users";
import type { Area, Incident, IncidentActivity, SessionUser, Team, User } from "./types";

assertServerOnlyStorageConfig();

type UpsertIncidentResult = { conflicts: Incident[] };

/** User-facing validation error: API routes must map this to HTTP 400 (not 500). */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

const NS = dataNamespace();
const backend = storageBackend();
const usePg = backend === "postgres";
const useRedis = backend === "redis";
const useFile = backend === "file";

if (useRedis && !hasRedis()) throw new Error("STORAGE_BACKEND=redis but Upstash Redis env vars are not set");
if (!usePg && !useRedis && !useFile) throw new Error(`Unsupported STORAGE_BACKEND: ${backend}`);

const INC_KEY = redisKey("fiberstar:incidents");
const TEAM_KEY = redisKey("fiberstar:teams");
const USER_KEY = redisKey("fiberstar:users");
const AREA_KEY = redisKey("fiberstar:areas");
const PRESENCE_KEY = redisKey("fiberstar:presence");
const incFile = path.join(process.cwd(), ".data", "incidents.json");
const teamFile = path.join(process.cwd(), ".data", "teams.json");
const userFile = path.join(process.cwd(), ".data", "users.json");
const areaFile = path.join(process.cwd(), ".data", "areas.json");
const presenceFile = path.join(process.cwd(), ".data", "presence.json");

function parseItem<T>(v: unknown): T | null {
  if (!v) return null;
  if (typeof v === "string") { try { return JSON.parse(v) as T; } catch { return null; } }
  return v as T;
}
async function readFile<T>(file: string): Promise<T[]> { try { return JSON.parse(await fs.readFile(file, "utf8")); } catch { return []; } }
async function writeFile<T>(file: string, list: T[]) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(list)); }

function stripRaw(i: Incident): Incident { return { ...i, rawText: "" }; }
function withRaw(i: Incident, prev: Incident | null | undefined): Incident { return i.rawText || !prev?.rawText ? i : { ...i, rawText: prev.rawText }; }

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
    address: "alamat", device: "device", impact: "dampak", status: "status",
    slaHours: "target SLA", notes: "catatan", holdReason: "alasan hold",
  };
  const summary = !previous
    ? "Tiket dibuat"
    : action === "held" ? `Hold: ${item.holdReason || "tanpa alasan"}`
      : action === "resumed" ? "Hold dilanjutkan"
        : action === "resolved" ? "Tiket done"
          : action === "reopened" ? "Tiket dibuka kembali"
            : action === "archived" ? "Tiket diarsipkan"
              : action === "restored" ? "Tiket dipulihkan dari arsip"
                : changed.length ? `Diubah: ${changed.map((key) => labels[key] ?? String(key)).join(", ")}` : "Tiket diperbarui";
  const entry: IncidentActivity = { id: `${at}_${actor.id}`, actorId: actor.id, actorName: actor.name, action, summary, at };
  return {
    ...item,
    createdById: previous ? previous.createdById || "legacy" : actor.id,
    createdByName: previous ? previous.createdByName || "Tidak tercatat (data lama)" : actor.name,
    updatedById: actor.id,
    updatedByName: actor.name,
    activity: [...(previous?.activity ?? []), entry],
  };
}

function sameMeaningfulIncident(a: Incident, b: Incident) {
  // Ignore audit stamps/activity/updatedAt when comparing idempotent retry payload.
  const norm = (i: Incident) => ({
    ...i,
    rawText: i.rawText ?? "",
    createdById: i.createdById ?? "", createdByName: i.createdByName ?? "",
    updatedById: i.updatedById ?? "", updatedByName: i.updatedByName ?? "",
    updatedAt: 0, activity: [] as IncidentActivity[],
  });
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/* ===================== Postgres ===================== */
function rowToIncident(r: any): Incident {
  const base: Incident = {
    id: r.id,
    areaId: r.area_id ?? undefined,
    createdById: r.created_by_id ?? undefined,
    createdByName: r.created_by_name ?? undefined,
    updatedById: r.updated_by_id ?? undefined,
    updatedByName: r.updated_by_name ?? undefined,
    activity: (r.activity ?? []) as IncidentActivity[],
    kind: r.kind,
    title: r.title ?? "",
    ticket: r.ticket ?? "",
    secondaryTicket: r.secondary_ticket ?? "",
    crt: r.crt ?? "",
    location: r.location ?? "",
    address: r.address ?? "",
    device: r.device ?? "",
    portPon: r.port_pon ?? "",
    impact: Number(r.impact ?? 0),
    pic: r.pic ?? "",
    tim: r.tim ?? "",
    contact: r.contact ?? "",
    openedAt: Number(r.opened_at),
    openTimeSource: (r.open_time_source ?? "Manual") as Incident["openTimeSource"],
    slaHours: Number(r.sla_hours),
    status: r.status ?? "",
    complaints: (r.complaints ?? []) as string[],
    actionItems: (r.action_items ?? []) as string[],
    rawText: r.raw_text ?? "",
    isPaused: !!r.is_paused,
    pausedSeconds: Number(r.paused_seconds ?? 0),
    pauseStartedAt: r.pause_started_at == null ? null : Number(r.pause_started_at),
    holdReason: r.hold_reason ?? "",
    holdHistory: (r.hold_history ?? []) as Incident["holdHistory"],
    isResolved: !!r.is_resolved,
    resolvedAt: r.resolved_at == null ? null : Number(r.resolved_at),
    isArchived: !!r.is_archived,
    archivedAt: r.archived_at == null ? null : Number(r.archived_at),
    restoredAt: r.restored_at == null ? null : Number(r.restored_at),
    notes: r.notes ?? "",
    version: Number(r.version ?? 0),
    createdAt: Number(r.created_at ?? r.ingested_at ?? Date.now()),
    updatedAt: Number(r.updated_at ?? Date.now()),
  };
  return normalizeIncident(base);
}
function incidentParams(i: Incident) {
  const anyI = i as any;
  return [
    NS, i.id, i.areaId ?? null, i.createdById ?? null, i.createdByName ?? null, i.updatedById ?? null, i.updatedByName ?? null,
    // The schema declares these NOT NULL; coalesce partial/offline payloads so a
    // missing optional field can never turn a client write into HTTP 500.
    i.kind ?? "", i.title ?? "", i.ticket ?? "", i.secondaryTicket ?? "", i.crt ?? "", i.location ?? "", i.address ?? "",
    i.device ?? "", i.portPon ?? "", i.impact ?? 0, i.pic ?? "", i.tim ?? "", i.contact ?? "",
    i.openedAt ?? Date.now(), null, i.resolvedAt ?? null, i.slaHours ?? DEFAULT_SLA_HOURS, i.rawText ?? "", anyI.source ?? "paste",
    i.isResolved ?? false, i.isArchived ?? false, i.archivedAt ?? null, i.restoredAt ?? null, i.isPaused ?? false, i.pauseStartedAt ?? null,
    i.pausedSeconds ?? 0, anyI.totalPausedSeconds ?? i.pausedSeconds ?? 0, i.holdReason ?? "", anyI.holdCount ?? (i.holdHistory?.length ?? 0),
    JSON.stringify(i.holdHistory ?? []), JSON.stringify(i.complaints ?? []), JSON.stringify(i.actionItems ?? []),
    i.notes ?? "", i.status ?? "", anyI.fiberNode ?? "", anyI.distributionPoint ?? "", JSON.stringify(anyI.olts ?? []),
    anyI.problemDetail ?? "", anyI.coordinate ?? "", anyI.capacity ?? "", i.openTimeSource ?? "Manual",
    anyI.identitas ?? "", anyI.area ?? "", anyI.daerah ?? "", anyI.kategori ?? "", anyI.incidentTicket ?? "",
    anyI.ttrCustomer ?? null, anyI.reopenedCount ?? 0, anyI.reopenedAt ?? null, i.version ?? 0, i.updatedAt ?? Date.now(), anyI.ingestedAt ?? i.createdAt ?? Date.now(),
    JSON.stringify(i.activity ?? []),
  ];
}
const INCIDENT_COLS = `namespace,id,area_id,created_by_id,created_by_name,updated_by_id,updated_by_name,kind,title,ticket,secondary_ticket,crt,location,address,device,port_pon,impact,pic,tim,contact,opened_at,target_at,resolved_at,sla_hours,raw_text,source,is_resolved,is_archived,archived_at,restored_at,is_paused,pause_started_at,paused_seconds,total_paused_seconds,hold_reason,hold_count,hold_history,complaints,action_items,notes,status,fiber_node,distribution_point,olts,problem_detail,coordinate,capacity,open_time_source,identitas,area,daerah,kategori,incident_ticket,ttr_customer,reopened_count,reopened_at,version,updated_at,ingested_at,activity`;
const INCIDENT_INSERT_SQL = `insert into incidents (${INCIDENT_COLS}) values (${Array.from({length:60},(_,i)=>`$${i+1}`).join(",")})`;
const INCIDENT_UPDATE_SQL = `update incidents set
  area_id=$3,created_by_id=$4,created_by_name=$5,updated_by_id=$6,updated_by_name=$7,
  kind=$8,title=$9,ticket=$10,secondary_ticket=$11,crt=$12,location=$13,address=$14,
  device=$15,port_pon=$16,impact=$17,pic=$18,tim=$19,contact=$20,
  opened_at=$21,target_at=$22,resolved_at=$23,sla_hours=$24,raw_text=$25,source=$26,
  is_resolved=$27,is_archived=$28,archived_at=$29,restored_at=$30,is_paused=$31,pause_started_at=$32,
  paused_seconds=$33,total_paused_seconds=$34,hold_reason=$35,hold_count=$36,
  hold_history=$37,complaints=$38,action_items=$39,notes=$40,status=$41,
  fiber_node=$42,distribution_point=$43,olts=$44,problem_detail=$45,coordinate=$46,capacity=$47,
  open_time_source=$48,identitas=$49,area=$50,daerah=$51,kategori=$52,incident_ticket=$53,
  ttr_customer=$54,reopened_count=$55,reopened_at=$56,version=$57,updated_at=$58,ingested_at=$59,activity=$60
where namespace=$1 and id=$2 and version < $57`;

function rowToTeam(r: any): Team { return normalizeTeam({ id: r.id, code: r.code, name: r.name ?? "", members: r.members ?? "", area: r.area ?? "", areaId: r.area_id ?? undefined, isActive: r.is_active !== false, createdAt: Number(r.created_at ?? 0), updatedAt: Number(r.updated_at ?? 0) }); }
function rowToArea(r: any): Area { return { id: r.id, code: r.code, name: r.name, active: !!r.active, createdAt: Number(r.created_at ?? 0), updatedAt: Number(r.updated_at ?? 0) }; }
function rowToUser(r: any): User { return normalizeUser({ id: r.id, username: r.username, name: r.name, role: r.role, areaIds: Array.isArray(r.area_ids) ? r.area_ids : (r.area_ids ?? []), active: !!r.active, mustSetPassword: !!r.must_set_password, passwordHash: r.password_hash ?? "", sessionVersion: Number(r.session_version ?? 0), lastSeenAt: r.last_seen_at == null ? null : Number(r.last_seen_at), createdAt: Number(r.created_at ?? 0), updatedAt: Number(r.updated_at ?? 0) }); }

const INCIDENT_LIST_SELECT = `id,area_id,created_by_id,created_by_name,updated_by_id,updated_by_name,kind,title,ticket,secondary_ticket,crt,location,address,device,port_pon,impact,pic,tim,contact,opened_at,target_at,resolved_at,sla_hours,''::text as raw_text,source,is_resolved,is_archived,archived_at,restored_at,is_paused,pause_started_at,paused_seconds,total_paused_seconds,hold_reason,hold_count,hold_history,complaints,action_items,notes,status,fiber_node,distribution_point,olts,problem_detail,coordinate,capacity,open_time_source,identitas,area,daerah,kategori,incident_ticket,ttr_customer,reopened_count,reopened_at,version,updated_at,ingested_at,activity`;

async function pgListIncidents(): Promise<Incident[]> {
  // Exclude raw_text from DB->server transfer (biggest egress driver). UI list doesn't use it.
  const res = await query<any>(`select ${INCIDENT_LIST_SELECT} from incidents where namespace = $1 order by opened_at desc`, [NS]);
  return res.rows.map(rowToIncident).map(stripRaw);
}
async function pgListIncidentsRaw(): Promise<Incident[]> {
  const res = await query<any>(`select * from incidents where namespace = $1 order by opened_at desc`, [NS]);
  return res.rows.map(rowToIncident);
}
async function pgListTeams(): Promise<Team[]> {
  const res = await query<any>(`select * from teams where namespace = $1 order by code asc`, [NS]);
  return res.rows.map(rowToTeam);
}
async function pgListAreas(): Promise<Area[]> {
  const res = await query<any>(`select * from areas where namespace = $1 order by code asc`, [NS]);
  return res.rows.map(rowToArea);
}
async function pgListUsers(): Promise<User[]> {
  const res = await query<any>(`select * from users where namespace = $1 order by name asc`, [NS]);
  return res.rows.map(rowToUser);
}
async function pgGetUserByUsername(username: string): Promise<User | null> {
  const u = sanitizeUsername(username);
  if (!u) return null;
  const res = await query<any>(`select * from users where namespace = $1 and lower(username) = $2 limit 1`, [NS, u]);
  return res.rows[0] ? rowToUser(res.rows[0]) : null;
}
async function pgGetUserById(id: string): Promise<User | null> {
  const res = await query<any>(`select * from users where namespace = $1 and id = $2 limit 1`, [NS, id]);
  return res.rows[0] ? rowToUser(res.rows[0]) : null;
}

async function pgUpsertAreas(items: Area[]) {
  if (!items.length) return;
  await withTransaction(async (client) => {
    for (const a of items) {
      await client.query(
        `insert into areas (namespace, id, code, name, active, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (namespace, id) do update set code=excluded.code, name=excluded.name, active=excluded.active, updated_at=excluded.updated_at`,
        [NS, a.id, a.code, a.name, a.active, a.createdAt ?? Date.now(), a.updatedAt ?? Date.now()],
      );
    }
  });
}

async function pgUpsertUsers(items: User[]) {
  if (!items.length) return;
  await withTransaction(async (client) => {
    for (const raw of items) {
      const u = normalizeUser(raw);
      await client.query(
        `insert into users (namespace, id, username, name, role, area_ids, active, must_set_password, password_hash, session_version, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12)
         on conflict (namespace, id) do update set
           username=excluded.username, name=excluded.name, role=excluded.role, area_ids=excluded.area_ids,
           active=excluded.active, must_set_password=excluded.must_set_password, password_hash=excluded.password_hash,
           session_version=excluded.session_version, updated_at=excluded.updated_at`,
        [NS, u.id, u.username, u.name, u.role, JSON.stringify(u.areaIds ?? []), u.active, u.mustSetPassword, u.passwordHash, u.sessionVersion ?? 0, u.createdAt ?? Date.now(), u.updatedAt ?? Date.now()],
      );
    }
  });
}

async function pgDeleteUsers(ids: string[]) {
  if (!ids.length) return;
  await query(`delete from users where namespace = $1 and id = any($2::text[])`, [NS, ids]);
}

async function pgUpsertTeams(items: Team[]) {
  if (!items.length) return;
  await withTransaction(async (client) => {
    for (const raw of items) {
      const t = normalizeTeam(raw);
      await client.query(
        `insert into teams (namespace, id, code, name, members, area, area_id, is_active, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         on conflict (namespace, id) do update set
           code=excluded.code, name=excluded.name, members=excluded.members, area=excluded.area, area_id=excluded.area_id, is_active=excluded.is_active, updated_at=excluded.updated_at`,
        [NS, t.id, t.code, t.name ?? "", t.members ?? "", t.area ?? "", t.areaId ?? null, t.isActive !== false, t.createdAt ?? Date.now(), t.updatedAt ?? Date.now()],
      );
    }
  });
}

async function pgDeleteTeams(ids: string[]) {
  if (!ids.length) return;
  await query(`delete from teams where namespace = $1 and id = any($2::text[])`, [NS, ids]);
}

async function pgDeleteIncidents(ids: string[]) {
  if (!ids.length) return;
  await query(`delete from incidents where namespace = $1 and id = any($2::text[])`, [NS, ids]);
}

async function pgUpsertIncidents(items: Incident[], actor?: SessionUser, validate?: (prev: Incident | null, next: Incident) => string | null): Promise<UpsertIncidentResult> {
  if (!items.length) return { conflicts: [] };
  return withTransaction(async (client) => {
    const ids = items.map((i) => i.id);
    const prevRes = await client.query<any>(`select * from incidents where namespace = $1 and id = any($2::text[]) for update`, [NS, ids]);
    const prevMap = new Map<string, Incident>(prevRes.rows.map((r: any) => [r.id, rowToIncident(r)]));
    const conflicts: Incident[] = [];

    for (const incoming of items) {
      const prev = prevMap.get(incoming.id) ?? null;
      // Preserve rawText when client sent empty but server has it.
      const merged = withRaw({ ...incoming }, prev);

      // Let validator inspect stored row and normalize final area/permissions.
      const err = validate?.(prev, merged);
      if (err) throw new ValidationError(err);

      // Idempotent offline retry: same version and same meaningful payload => no-op, no duplicate audit.
      if (prev && (prev.version ?? 0) === (merged.version ?? 0) && sameMeaningfulIncident(prev, merged)) {
        continue;
      }
      // Version conflict: stored is newer than incoming.
      if (prev && typeof prev.version === "number" && prev.version > (merged.version ?? 0)) {
        conflicts.push(stripRaw(prev));
        continue;
      }
      // Also conflict when same version but different payload (concurrent edit raced).
      if (prev && (prev.version ?? 0) === (merged.version ?? 0) && !sameMeaningfulIncident(prev, merged)) {
        conflicts.push(stripRaw(prev));
        continue;
      }

      const audited = auditedIncident(merged, prev, actor);
      // Ensure monotonic version/write time for stored row.
      const nextRow: Incident = {
        ...audited,
        version: prev ? Math.max((prev.version ?? 0) + 1, (merged.version ?? 0)) : ((merged.version ?? 0) || 1),
        updatedAt: Date.now(),
      };
      // For create, respect incoming version if client provided (normally 1).
      if (!prev) {
        nextRow.version = (merged.version ?? 0) || 1;
      } else {
        // keep client's incremented version when it's exactly prev+1; else force prev+1
        const expected = (prev.version ?? 0) + 1;
        nextRow.version = (merged.version ?? 0) === expected ? (merged.version as number) : expected;
      }

      if (prev) {
        const res = await client.query(INCIDENT_UPDATE_SQL, incidentParams(nextRow));
        if ((res.rowCount ?? 0) === 0) {
          const fresh = await client.query<any>(`select * from incidents where namespace=$1 and id=$2`, [NS, nextRow.id]);
          if (fresh.rows[0]) conflicts.push(stripRaw(rowToIncident(fresh.rows[0])));
          continue;
        }
      } else {
        try {
          await client.query(INCIDENT_INSERT_SQL, incidentParams(nextRow));
        } catch (e: any) {
          // Concurrent create raced: treat as conflict, do not overwrite.
          if (String(e?.code) === '23505') {
            const fresh = await client.query<any>(`select * from incidents where namespace=$1 and id=$2`, [NS, nextRow.id]);
            if (fresh.rows[0]) conflicts.push(stripRaw(rowToIncident(fresh.rows[0])));
            continue;
          }
          throw e;
        }
      }
      prevMap.set(nextRow.id, nextRow); // protect against duplicate IDs in same request
    }
    return { conflicts };
  });
}

/* ===================== Redis/file legacy-compatible path ===================== */
async function kvListIncidents(): Promise<Incident[]> {
  if (!hasRedis()) return (await readFile<Incident>(incFile)).map(normalizeIncident).map(stripRaw);
  const map = await getRedis().hgetall<Record<string, unknown>>(INC_KEY);
  if (!map) return [];
  return Object.values(map).map(parseItem<Incident>).filter((i): i is Incident => i !== null).map(normalizeIncident).map(stripRaw);
}
async function kvUpsertIncidents(items: Incident[], actor?: SessionUser): Promise<UpsertIncidentResult> {
  if (!items.length) return { conflicts: [] };
  const conflicts: Incident[] = [];
  if (!hasRedis()) {
    const map = new Map((await readFile<Incident>(incFile)).map((i) => [i.id, i]));
    for (const incoming of items) {
      const prev = map.get(incoming.id);
      const merged = withRaw(incoming, prev ?? null);
      if (prev && (prev.version ?? 0) === (merged.version ?? 0) && sameMeaningfulIncident(prev, merged)) continue;
      if (prev && typeof prev.version === "number" && prev.version > (merged.version ?? 0)) { conflicts.push(prev); continue; }
      if (prev && (prev.version ?? 0) === (merged.version ?? 0) && !sameMeaningfulIncident(prev, merged)) { conflicts.push(prev); continue; }
      const audited = auditedIncident(merged, prev ?? null, actor);
      const next = { ...audited, version: prev ? (prev.version ?? 0) + 1 : ((merged.version ?? 0) || 1), updatedAt: Date.now() };
      map.set(next.id, next);
    }
    await writeFile(incFile, [...map.values()]);
    return { conflicts };
  }
  const stored = await Promise.all(items.map((i) => getRedis().hget(INC_KEY, String(i.id)).then(parseItem<Incident>).catch(() => null)));
  const pending: Incident[] = [];
  items.forEach((incoming, k) => {
    const prev = stored[k];
    const merged = withRaw(incoming, prev ?? null);
    if (prev && (prev.version ?? 0) === (merged.version ?? 0) && sameMeaningfulIncident(prev, merged)) return;
    if (prev && typeof prev.version === "number" && prev.version > (merged.version ?? 0)) { conflicts.push(prev); return; }
    if (prev && (prev.version ?? 0) === (merged.version ?? 0) && !sameMeaningfulIncident(prev, merged)) { conflicts.push(prev); return; }
    const audited = auditedIncident(merged, prev ?? null, actor);
    pending.push({ ...audited, version: prev ? (prev.version ?? 0) + 1 : ((merged.version ?? 0) || 1), updatedAt: Date.now() });
  });
  if (pending.length) {
    const record: Record<string, Incident> = {};
    pending.forEach((i) => { record[String(i.id)] = i; });
    await getRedis().hset(INC_KEY, record);
  }
  return { conflicts };
}
async function kvDeleteIncidents(ids: string[]) { if (!ids.length) return; if (!hasRedis()) return writeFile(incFile, (await readFile<Incident>(incFile)).filter((i) => !ids.includes(i.id))); await getRedis().hdel(INC_KEY, ...ids); }
async function kvListTeams(): Promise<Team[]> { if (!hasRedis()) return (await readFile<Team>(teamFile)).map(normalizeTeam); const map = await getRedis().hgetall<Record<string, unknown>>(TEAM_KEY); if (!map) return []; return Object.values(map).map(parseItem<Team>).filter((t): t is Team => t !== null).map(normalizeTeam); }
async function kvUpsertTeams(items: Team[]) { if (!items.length) return; const list = items.map(normalizeTeam); if (!hasRedis()) { const map = new Map((await readFile<Team>(teamFile)).map((t) => [t.id, t])); list.forEach((t) => map.set(t.id, t)); return writeFile(teamFile, [...map.values()]); } const record: Record<string, Team> = {}; list.forEach((t) => { record[String(t.id)] = t; }); await getRedis().hset(TEAM_KEY, record); }
async function kvDeleteTeams(ids: string[]) { if (!ids.length) return; if (!hasRedis()) return writeFile(teamFile, (await readFile<Team>(teamFile)).filter((t) => !ids.includes(t.id))); await getRedis().hdel(TEAM_KEY, ...ids); }
async function kvListUsers(): Promise<User[]> { if (!hasRedis()) return (await readFile<User>(userFile)).map((u) => normalizeUser(u as Partial<User>)); const map = await getRedis().hgetall<Record<string, unknown>>(USER_KEY); if (!map) return []; return Object.values(map).map(parseItem<User>).filter((u): u is User => u !== null).map((u) => normalizeUser(u as Partial<User>)); }
async function kvGetUserByUsername(username: string): Promise<User | null> { const u = sanitizeUsername(username); if (!u) return null; return (await kvListUsers()).find((x) => x.username === u) ?? null; }
async function kvGetUserById(id: string): Promise<User | null> { return (await kvListUsers()).find((x) => x.id === id) ?? null; }
async function kvUpsertUsers(items: User[]) { if (!items.length) return; const list = items.map(normalizeUser); if (!hasRedis()) { const map = new Map((await readFile<User>(userFile)).map((u) => [u.id, normalizeUser(u as Partial<User>)] as [string, User])); list.forEach((u) => map.set(u.id, u)); return writeFile(userFile, [...map.values()]); } const record: Record<string, User> = {}; list.forEach((u) => { record[String(u.id)] = u; }); await getRedis().hset(USER_KEY, record); }
async function kvDeleteUsers(ids: string[]) { if (!ids.length) return; if (!hasRedis()) return writeFile(userFile, (await readFile<User>(userFile)).filter((u) => !ids.includes(u.id))); await getRedis().hdel(USER_KEY, ...ids); }
async function kvListAreas(): Promise<Area[]> { if (!hasRedis()) return readFile<Area>(areaFile); const map = await getRedis().hgetall<Record<string, unknown>>(AREA_KEY); if (!map) return []; return Object.values(map).map(parseItem<Area>).filter((a): a is Area => a !== null); }
async function kvUpsertAreas(items: Area[]) { if (!items.length) return; if (!hasRedis()) { const map = new Map((await readFile<Area>(areaFile)).map((a) => [a.id, a])); items.forEach((a) => map.set(a.id, a)); return writeFile(areaFile, [...map.values()]); } const record: Record<string, Area> = {}; items.forEach((a) => { record[a.id] = a; }); await getRedis().hset(AREA_KEY, record); }

/* ===================== Public API ===================== */
async function pgListIncidentsDigest(areaIds?: string[] | null): Promise<string> {
  // Lightweight signature to avoid transferring full rows when nothing changed.
  const base = `select count(*)::int as c, coalesce(max(updated_at),0)::bigint as u, coalesce(max(version),0)::int as v, coalesce(sum(case when is_archived then 1 else 0 end),0)::int as a from incidents where namespace = $1`;
  const res = (areaIds === null || areaIds === undefined)
    ? await query<any>(base, [NS])
    : areaIds.length === 0
      ? { rows: [{ c: 0, u: 0, v: 0, a: 0 }] } as any
      : await query<any>(base + ` and area_id = any($2::text[])`, [NS, areaIds]);
  const r = res.rows[0] ?? { c: 0, u: 0, v: 0, a: 0 };
  return `${r.c}:${r.u}:${r.v}:${r.a}`;
}

async function pgListTeamsDigest(_areaIds?: string[] | null): Promise<string> {
  // Tim global (tidak terkait area) — digest harus global agar update nama tim tetap invalidate cache/ETag.
  const res = await query<any>(`select count(*)::int as c, coalesce(max(updated_at),0)::bigint as u from teams where namespace = $1`, [NS]);
  const r = res.rows[0] ?? { c: 0, u: 0 };
  return `${r.c}:${r.u}`;
}

async function pgListAreasDigest(areaIds?: string[] | null): Promise<string> {
  const base = `select count(*)::int as c, coalesce(max(updated_at),0)::bigint as u from areas where namespace = $1`;
  const res = (areaIds === null || areaIds === undefined)
    ? await query<any>(base, [NS])
    : areaIds.length === 0
      ? { rows: [{ c: 0, u: 0 }] } as any
      : await query<any>(base + ` and id = any($2::text[])`, [NS, areaIds]);
  const r = res.rows[0] ?? { c: 0, u: 0 };
  return `${r.c}:${r.u}`;
}

export async function listIncidentsDigest(areaIds?: string[] | null): Promise<string> {
  // Backward-compatible name: digest covers incidents+teams+areas so 304 is safe.
  if (!usePg) {
    const all = await (async () => {
      if (!hasRedis()) return (await readFile<Incident>(incFile)).map(normalizeIncident);
      const map = await getRedis().hgetall<Record<string, unknown>>(INC_KEY);
      if (!map) return [] as Incident[];
      return Object.values(map).map(parseItem<Incident>).filter((i): i is Incident => i !== null).map(normalizeIncident);
    })();
    const scoped = (areaIds === null || areaIds === undefined) ? all : (() => { const set = new Set(areaIds); return all.filter((i) => i.areaId && set.has(i.areaId)); })();
    const u = scoped.reduce((m, i) => Math.max(m, Number(i.updatedAt ?? 0)), 0);
    const v = scoped.reduce((m, i) => Math.max(m, Number(i.version ?? 0)), 0);
    const a = scoped.filter((i) => i.isArchived).length;
    const teams = await kvListTeams();
    // Tim global (tidak terkait area).
    const scopedTeams = teams;
    const tu = scopedTeams.reduce((m, t) => Math.max(m, Number(t.updatedAt ?? 0)), 0);
    const areas = await kvListAreas();
    const scopedAreas = (areaIds === null || areaIds === undefined) ? areas : (() => { const set = new Set(areaIds); return areas.filter((a) => set.has(a.id)); })();
    const au = scopedAreas.reduce((m, a) => Math.max(m, Number(a.updatedAt ?? 0)), 0);
    return `i=${scoped.length}:${u}:${v}:${a}|t=${scopedTeams.length}:${tu}|a=${scopedAreas.length}:${au}`;
  }
  const [i, t, a] = await Promise.all([pgListIncidentsDigest(areaIds), pgListTeamsDigest(areaIds), pgListAreasDigest(areaIds)]);
  return `i=${i}|t=${t}|a=${a}`;
}

export async function listIncidents(areaIds?: string[] | null): Promise<Incident[]> {
  if (!usePg) {
    const all = await kvListIncidents();
    if (areaIds === null || areaIds === undefined) return all;
    const set = new Set(areaIds);
    return all.filter((i) => i.areaId && set.has(i.areaId));
  }
  // No argument means "all rows in this namespace" (same as Redis/file mode).
  // An explicit empty array is a real empty scope and must stay empty.
  if (areaIds === null || areaIds === undefined) return pgListIncidents();
  if (areaIds.length === 0) return [];
  const res = await query<any>(`select * from incidents where namespace = $1 and area_id = any($2::text[]) order by opened_at desc`, [NS, areaIds]);
  return res.rows.map(rowToIncident).map(stripRaw);
}
export async function listIncidentsForServer(areaIds?: string[] | null): Promise<Incident[]> {
  if (!usePg) {
    const all = await listIncidentsRaw();
    if (areaIds === null || areaIds === undefined) return all;
    const set = new Set(areaIds);
    return all.filter((i) => i.areaId && set.has(i.areaId));
  }
  if (areaIds === null || areaIds === undefined) {
    const res = await query<any>(`select * from incidents where namespace = $1 order by opened_at desc`, [NS]);
    return res.rows.map(rowToIncident);
  }
  if (areaIds.length === 0) return [];
  const res = await query<any>(`select * from incidents where namespace = $1 and area_id = any($2::text[]) order by opened_at desc`, [NS, areaIds]);
  return res.rows.map(rowToIncident);
}

/** Normalisasi nomor tiket: harus identik dengan sisi SQL (`upper(btrim(ticket, E' \t\r\n'))`). */
const normTicketKey = (v: unknown) => String(v ?? "").trim().toUpperCase();

/**
 * Cari tiket yang sudah ada berdasarkan nomor tiket (case-insensitive, trim) di seluruh namespace.
 * Hanya mengembalikan kolom minimal — tanpa raw_text/activity — untuk cek duplikat di POST.
 */
export async function findIncidentsByTicketNumbers(tickets: string[]): Promise<Pick<Incident, "id" | "ticket" | "areaId">[]> {
  const keys = [...new Set(tickets.map(normTicketKey).filter((k) => k && k !== "-"))];
  if (!keys.length) return [];
  if (!usePg) {
    const set = new Set(keys);
    return (await listIncidentsRaw())
      .filter((i) => set.has(normTicketKey(i.ticket)))
      .map((i) => ({ id: i.id, ticket: i.ticket, areaId: i.areaId }));
  }
  const res = await query<any>(
    `select id, ticket, area_id from incidents where namespace = $1 and upper(btrim(ticket, E' \\t\\r\\n')) = any($2::text[]) order by opened_at desc`,
    [NS, keys],
  );
  return res.rows.map((r: any) => ({ id: r.id, ticket: r.ticket ?? "", areaId: r.area_id ?? undefined }));
}

/** Ambil tiket berdasarkan daftar id (tanpa raw_text; upsert mempertahankan raw_text tersimpan via `withRaw`). */
export async function findIncidentsByIds(ids: string[]): Promise<Incident[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return [];
  if (!usePg) {
    const set = new Set(unique);
    return (await listIncidentsRaw()).filter((i) => set.has(i.id));
  }
  const res = await query<any>(
    `select ${INCIDENT_LIST_SELECT} from incidents where namespace = $1 and id = any($2::text[])`,
    [NS, unique],
  );
  return res.rows.map(rowToIncident);
}

export async function listTeams(_areaIds?: string[] | null): Promise<Team[]> {
  // Tim bersifat global (tidak terkait area). Tiket yang tetap punya area.
  if (!usePg) return kvListTeams();
  return pgListTeams();
}
export async function listAreas(areaIds?: string[] | null): Promise<Area[]> {
  if (!usePg) {
    const all = await kvListAreas();
    if (areaIds === null || areaIds === undefined) return all;
    const set = new Set(areaIds);
    return all.filter((a) => set.has(a.id));
  }
  if (areaIds === null || areaIds === undefined) return pgListAreas();
  if (areaIds.length === 0) return [];
  const res = await query<any>(`select * from areas where namespace = $1 and id = any($2::text[]) order by code asc`, [NS, areaIds]);
  return res.rows.map(rowToArea);
}
export async function listUsers(): Promise<User[]> { return usePg ? pgListUsers() : kvListUsers(); }
export async function getUserByUsername(username: string): Promise<User | null> { return usePg ? pgGetUserByUsername(username) : kvGetUserByUsername(username); }
export async function getUserById(id: string): Promise<User | null> { return usePg ? pgGetUserById(id) : kvGetUserById(id); }

export async function upsertAreas(items: Area[]) { return usePg ? pgUpsertAreas(items) : kvUpsertAreas(items); }
export async function upsertUsers(items: User[]) { return usePg ? pgUpsertUsers(items) : kvUpsertUsers(items); }
export async function touchUserPresence(id: string, at: number) {
  if (usePg) {
    const result = await query(`update users set last_seen_at = $3 where namespace = $1 and id = $2 and active = true`, [NS, id, at]);
    return (result.rowCount ?? 0) > 0;
  }
  const user = await kvGetUserById(id);
  if (!user || !user.active) return false;
  if (useRedis) {
    await getRedis().hset(PRESENCE_KEY, { [id]: at });
  } else {
    const entries = (await readFile<{ id: string; lastSeenAt: number }>(presenceFile)).filter((entry) => entry.id !== id);
    await writeFile(presenceFile, [...entries, { id, lastSeenAt: at }]);
  }
  return true;
}

export async function listUserPresence(cutoff: number): Promise<{ id: string; lastSeenAt: number }[]> {
  if (usePg) {
    const result = await query<any>(`select id, last_seen_at from users where namespace = $1 and active = true and last_seen_at >= $2`, [NS, cutoff]);
    return result.rows.map((row) => ({ id: row.id, lastSeenAt: Number(row.last_seen_at) }));
  }
  const activeIds = new Set((await kvListUsers()).filter((user) => user.active).map((user) => user.id));
  const presence = useRedis
    ? await getRedis().hgetall<Record<string, unknown>>(PRESENCE_KEY) ?? {}
    : Object.fromEntries((await readFile<{ id: string; lastSeenAt: number }>(presenceFile)).map((entry) => [entry.id, entry.lastSeenAt]));
  return Object.entries(presence).flatMap(([id, value]) => {
    const lastSeenAt = Number(value);
    return activeIds.has(id) && Number.isFinite(lastSeenAt) && lastSeenAt >= cutoff ? [{ id, lastSeenAt }] : [];
  });
}
export async function deleteUsers(ids: string[]) { return usePg ? pgDeleteUsers(ids) : kvDeleteUsers(ids); }
export async function upsertTeams(items: Team[]) { return usePg ? pgUpsertTeams(items) : kvUpsertTeams(items); }
export async function deleteTeams(ids: string[]) { return usePg ? pgDeleteTeams(ids) : kvDeleteTeams(ids); }
export async function deleteIncidents(ids: string[]) { return usePg ? pgDeleteIncidents(ids) : kvDeleteIncidents(ids); }

export async function upsertIncidents(items: Incident[], actor?: SessionUser): Promise<UpsertIncidentResult> {
  return usePg ? pgUpsertIncidents(items, actor) : kvUpsertIncidents(items, actor);
}

// Used by API routes to enforce area/permission checks atomically against stored rows.
export async function upsertIncidentsChecked(items: Incident[], actor: SessionUser, validate: (prev: Incident | null, next: Incident) => string | null): Promise<UpsertIncidentResult> {
  if (!items.length) return { conflicts: [] };
  if (usePg) return pgUpsertIncidents(items, actor, validate);
  // Redis/file transition mode: keep previous behavior (best-effort; no single-row lock available in Upstash REST).
  for (const incoming of items) {
    const prev = (await listIncidentsRaw()).find((i) => i.id === incoming.id) ?? null;
    const err = validate(prev, incoming);
    if (err) throw new ValidationError(err);
  }
  return kvUpsertIncidents(items, actor);
}

async function listIncidentsRaw(): Promise<Incident[]> {
  if (!usePg) {
    if (!hasRedis()) return (await readFile<Incident>(incFile)).map(normalizeIncident);
    const map = await getRedis().hgetall<Record<string, unknown>>(INC_KEY);
    if (!map) return [];
    return Object.values(map).map(parseItem<Incident>).filter((i): i is Incident => i !== null).map(normalizeIncident);
  }
  return pgListIncidentsRaw();
}

export async function ensureBootstrapUsers() {
  const now = Date.now();
  const jakarta: Area = { id: "jkt", code: "JKT", name: "Jakarta Raya", active: true, createdAt: now, updatedAt: now };
  const currentAreas = await listAreas();
  const knownAreaIds = new Set(currentAreas.map((a) => a.id));
  const legacyJakIds = ["jak1", "jak2"].filter((id) => knownAreaIds.has(id));

  // Migrate legacy JAK1/JAK2 -> single Jakarta Raya area.
  if (legacyJakIds.length) {
    if (!knownAreaIds.has(jakarta.id)) await upsertAreas([jakarta]);
    if (usePg) {
      for (const oldId of legacyJakIds) {
        await query(`update incidents set area_id = $3 where namespace = $1 and area_id = $2`, [NS, oldId, jakarta.id]);
        await query(`update teams set area_id = $3 where namespace = $1 and area_id = $2`, [NS, oldId, jakarta.id]);
      }
      await query(`update users set area_ids = (
        select coalesce(jsonb_agg(distinct mapped_id), '[]'::jsonb) from (
          select case when value #>> '{}' in ('jak1', 'jak2') then $2 else value #>> '{}' end as mapped_id
          from jsonb_array_elements(coalesce(area_ids, '[]'::jsonb)) as t(value)
        ) s where mapped_id is not null and mapped_id <> ''
      ), updated_at = $3 where namespace = $1 and (area_ids ? 'jak1' or area_ids ? 'jak2')`, [NS, jakarta.id, now]);
      await query(`delete from areas where namespace = $1 and id in ('jak1','jak2')`, [NS]);
    } else {
      await upsertAreas([{ ...jakarta, updatedAt: now }]);
      const rawIncidents = await listIncidentsRaw();
      const remappedIncidents = rawIncidents.map((i) => legacyJakIds.includes(i.areaId ?? "") ? { ...i, areaId: jakarta.id, updatedAt: now } : i);
      const changedIncidents = remappedIncidents.filter((i, idx) => i.areaId !== rawIncidents[idx]?.areaId);
      if (changedIncidents.length) {
        if (useRedis) await getRedis().hset(INC_KEY, Object.fromEntries(remappedIncidents.map((i) => [i.id, JSON.stringify(i)])));
        else await writeFile(incFile, remappedIncidents);
      }
      const rawTeams = await listTeams();
      const changedTeams = rawTeams.flatMap((t) => legacyJakIds.includes(t.areaId ?? "") ? [{ ...t, areaId: jakarta.id, updatedAt: now }] : []);
      if (changedTeams.length) await upsertTeams(changedTeams);
      const beforeUsers = await listUsers();
      const changedUsers = beforeUsers.flatMap((u) => {
        const hasLegacy = u.areaIds.some((id) => legacyJakIds.includes(id));
        if (!hasLegacy) return [];
        const next = Array.from(new Set(u.areaIds.map((id) => legacyJakIds.includes(id) ? jakarta.id : id)));
        return [{ ...u, areaIds: next, updatedAt: now }];
      });
      if (changedUsers.length) await upsertUsers(changedUsers);
      // Remove legacy area rows from store
      if (useRedis) {
        for (const id of legacyJakIds) await getRedis().hdel(AREA_KEY, id);
      } else {
        const remaining = (await listAreas()).filter((a) => !legacyJakIds.includes(a.id));
        await writeFile(areaFile, remaining.map((a) => a.id === jakarta.id ? { ...a, code: "JKT", name: "Jakarta Raya", updatedAt: now } : a));
      }
    }
  } else if (!knownAreaIds.has(jakarta.id)) {
    await upsertAreas([jakarta]);
  } else {
    // Ensure canonical name/code for the merged area.
    const current = currentAreas.find((a) => a.id === jakarta.id);
    if (current && (current.code !== "JKT" || current.name !== "Jakarta Raya")) {
      await upsertAreas([{ ...current, code: "JKT", name: "Jakarta Raya", updatedAt: now }]);
    }
  }

  const existing = await listUsers();
  const adminPassword = process.env.APP_PASSWORD;
  if (!existing.some((u) => u.username === "superadmin")) {
    if (!adminPassword) throw new Error("APP_PASSWORD is required to bootstrap the superuser account");
    await upsertUsers([normalizeUser({
      id: "usr_superadmin", username: "superadmin", name: "Superuser", role: "SUPER_ADMIN", areaIds: [], active: true,
      passwordHash: hashPassword(adminPassword), createdAt: now, updatedAt: now,
    })]);
  }

  const oldDemoUsers = existing.filter((u) => ["pic", "leader"].includes(u.username) && u.active);
  if (oldDemoUsers.length) await upsertUsers(oldDemoUsers.map((u) => ({ ...u, active: false, updatedAt: now })));

  const roster: Array<{ name: string; username: string; role: User["role"]; areaIds: string[] }> = [
    ...["Randi", "Sam", "Eway", "Syarifuddin", "Eri", "Agiel", "Wahidin", "Deri", "Ilham"].map((name) => ({ name, username: name.toLowerCase(), role: "PIC_AREA" as const, areaIds: ["jkt"] })),
    { name: "Zaenal Arifin", username: "zaenal.arifin", role: "LEADER_AREA", areaIds: ["jkt"] },
    { name: "Aby Munir", username: "aby.munir", role: "LEADER_AREA", areaIds: ["jkt"] },
  ];
  const currentUsers = await listUsers();
  const existingNames = new Set(currentUsers.map((u) => u.username));
  const pending = roster.filter((u) => !existingNames.has(u.username)).map((u) => normalizeUser({
    id: `usr_${u.username.replace(/[^a-z0-9]+/g, "_")}`,
    ...u,
    active: false,
    mustSetPassword: true,
    passwordHash: hashPassword("fiberstar2026"),
    createdAt: now,
    updatedAt: now,
  }));
  if (pending.length) await upsertUsers(pending);
  return listUsers();
}
