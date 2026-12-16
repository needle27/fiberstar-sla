#!/usr/bin/env node
/**
 * Migrate FiberStar SLA data from Upstash Redis to Postgres.
 *
 * Default: DRY RUN (no DB writes). Pass --apply to write.
 *
 * Required env:
 *   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_*)
 *   DATABASE_URL
 * Optional:
 *   REDIS_NAMESPACE / DATA_NAMESPACE / VERCEL_ENV (preview/production)
 *   TARGET_NAMESPACE (defaults to DATA_NAMESPACE/VERCEL_ENV-derived)
 *   SOURCE_NAMESPACE (defaults to REDIS_NAMESPACE/VERCEL_ENV-derived)
 *
 * Safety:
 * - Never prints secrets or raw record contents.
 * - Does not delete Redis keys.
 * - Does not overwrite rows that already exist with different content unless --force is passed.
 * - Idempotent: rerun skips identical rows.
 */

import { createHash } from "node:crypto";
import process from "node:process";
import { Redis } from "@upstash/redis";
import pg from "pg";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const force = args.has("--force");
const verbose = args.has("--verbose");

function env(name) {
  const v = process.env[name];
  return typeof v === "string" && v.trim() ? v.trim() : "";
}
function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}
function nsDefault() {
  const explicit = env("DATA_NAMESPACE") || env("REDIS_NAMESPACE");
  if (explicit) return explicit;
  if (process.env.VERCEL_ENV === "preview") return "preview";
  if (process.env.VERCEL_ENV === "production") return "production";
  return process.env.NODE_ENV === "production" ? "production" : "dev";
}
const sourceNamespace = env("SOURCE_NAMESPACE") || env("REDIS_NAMESPACE") || (process.env.VERCEL_ENV === "preview" ? "preview" : "");
const targetNamespace = env("TARGET_NAMESPACE") || nsDefault();
const key = (k) => (sourceNamespace ? `${sourceNamespace}:${k}` : k);

const redisUrl = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
const redisToken = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
const databaseUrl = env("DATABASE_URL");
if (!redisUrl || !redisToken) fail("Missing Upstash Redis REST env vars.");
if (!databaseUrl) fail("Missing DATABASE_URL.");
if (/sslmode=/i.test(databaseUrl) === false && !/supabase\.(co|com)/.test(databaseUrl)) {
  // no-op; local postgres may not need sslmode
}

const redis = new Redis({ url: redisUrl, token: redisToken });
const ssl = process.env.DATABASE_SSL === "false" ? false : (/supabase\.(co|com)/.test(databaseUrl) || process.env.VERCEL === "1" ? { rejectUnauthorized: false } : false);
const pool = new pg.Pool({ connectionString: databaseUrl, ssl, max: 2 });

function parseItem(v) {
  if (!v) return null;
  if (typeof v === "string") { try { return JSON.parse(v); } catch { return null; } }
  return v;
}
async function readHash(redisKeyName) {
  const map = await redis.hgetall(redisKeyName);
  if (!map || typeof map !== "object") return [];
  return Object.values(map).map(parseItem).filter(Boolean);
}
function digest(obj) {
  return createHash("sha256").update(JSON.stringify(obj)).digest("hex");
}
function summarize(name, rows) {
  console.log(`${name}: ${rows.length} row(s)`);
}

function asArray(v) { return Array.isArray(v) ? v : []; }
function normArea(a) {
  return {
    id: String(a.id ?? ""), code: String(a.code ?? ""), name: String(a.name ?? ""),
    active: !!a.active, created_at: Number(a.createdAt ?? a.created_at ?? Date.now()), updated_at: Number(a.updatedAt ?? a.updated_at ?? Date.now()),
  };
}
function normUser(u) {
  return {
    id: String(u.id ?? ""), username: String(u.username ?? "").trim().toLowerCase(), name: String(u.name ?? ""),
    role: String(u.role ?? "PIC_AREA"), area_ids: JSON.stringify(asArray(u.areaIds ?? u.area_ids)),
    active: !!u.active, must_set_password: !!(u.mustSetPassword ?? u.must_set_password),
    password_hash: String(u.passwordHash ?? u.password_hash ?? ""), session_version: Number(u.sessionVersion ?? u.session_version ?? 0),
    created_at: Number(u.createdAt ?? u.created_at ?? Date.now()), updated_at: Number(u.updatedAt ?? u.updated_at ?? Date.now()),
  };
}
function normTeam(t) {
  return {
    id: String(t.id ?? ""), code: String(t.code ?? "").trim(), name: String(t.name ?? ""),
    members: String(t.members ?? ""),
    area: String(t.area ?? ""), area_id: t.areaId ?? t.area_id ?? null,
    is_active: t.isActive !== false && t.is_active !== false,
    created_at: Number(t.createdAt ?? t.created_at ?? Date.now()), updated_at: Number(t.updatedAt ?? t.updated_at ?? Date.now()),
  };
}
function normIncident(i) {
  const n = (v, d = null) => (v === undefined ? d : v);
  return {
    id: String(i.id ?? ""),
    area_id: n(i.areaId, null), created_by_id: n(i.createdById, null), created_by_name: n(i.createdByName, null),
    updated_by_id: n(i.updatedById, null), updated_by_name: n(i.updatedByName, null),
    kind: String(i.kind ?? "INCIDENT"), title: String(i.title ?? ""), ticket: String(i.ticket ?? ""), secondary_ticket: String(i.secondaryTicket ?? ""),
    crt: String(i.crt ?? ""), location: String(i.location ?? ""), address: String(i.address ?? ""), device: String(i.device ?? ""), port_pon: String(i.portPon ?? ""),
    impact: Number(i.impact ?? 0), pic: String(i.pic ?? ""), tim: String(i.tim ?? ""), contact: String(i.contact ?? ""),
    opened_at: Number(i.openedAt ?? 0), target_at: null, resolved_at: n(i.resolvedAt, null), sla_hours: Number(i.slaHours ?? 0),
    raw_text: String(i.rawText ?? ""), source: String(i.source ?? "paste"),
    is_resolved: !!i.isResolved, is_archived: !!i.isArchived, archived_at: n(i.archivedAt, null), restored_at: n(i.restoredAt, null),
    is_paused: !!i.isPaused, pause_started_at: n(i.pauseStartedAt, null), paused_seconds: Number(i.pausedSeconds ?? 0),
    total_paused_seconds: Number(i.totalPausedSeconds ?? i.pausedSeconds ?? 0), hold_reason: String(i.holdReason ?? ""), hold_count: Number(i.holdCount ?? (Array.isArray(i.holdHistory) ? i.holdHistory.length : 0)),
    hold_history: JSON.stringify(asArray(i.holdHistory)), complaints: JSON.stringify(asArray(i.complaints)), action_items: JSON.stringify(asArray(i.actionItems)),
    notes: String(i.notes ?? ""), status: String(i.status ?? ""), fiber_node: String(i.fiberNode ?? ""), distribution_point: String(i.distributionPoint ?? ""),
    olts: JSON.stringify(asArray(i.olts)), problem_detail: String(i.problemDetail ?? ""), coordinate: String(i.coordinate ?? ""), capacity: String(i.capacity ?? ""),
    open_time_source: String(i.openTimeSource ?? ""), identitas: String(i.identitas ?? ""), area: String(i.area ?? ""), daerah: String(i.daerah ?? ""),
    kategori: String(i.kategori ?? ""), incident_ticket: String(i.incidentTicket ?? ""), ttr_customer: n(i.ttrCustomer, null), reopened_count: Number(i.reopenedCount ?? 0),
    reopened_at: n(i.reopenedAt, null), version: Number(i.version ?? 0), updated_at: Number(i.updatedAt ?? Date.now()), ingested_at: Number(i.ingestedAt ?? i.createdAt ?? Date.now()),
    activity: JSON.stringify(asArray(i.activity)),
  };
}

async function existingMap(client, table) {
  const res = await client.query(`select id from ${table} where namespace = $1`, [targetNamespace]);
  return new Set(res.rows.map((r) => r.id));
}
async function existingRow(client, table, id) {
  const res = await client.query(`select * from ${table} where namespace = $1 and id = $2`, [targetNamespace, id]);
  return res.rows[0] ?? null;
}

async function upsert(client, table, cols, row, conflictCols = ["namespace", "id"]) {
  const values = cols.map((c) => row[c]);
  const params = cols.map((_, i) => `$${i + 1}`);
  const updates = cols.filter((c) => !conflictCols.includes(c)).map((c) => `${c}=excluded.${c}`);
  const sql = `insert into ${table} (${cols.join(",")}) values (${params.join(",")})
    on conflict (${conflictCols.join(",")}) do ${updates.length ? `update set ${updates.join(",")}` : "nothing"}`;
  if (apply) await client.query(sql, values);
}

async function main() {
  console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN"}`);
  console.log(`Source namespace: ${sourceNamespace || "(none)"}`);
  console.log(`Target namespace: ${targetNamespace}`);
  console.log(`Force overwrite different rows: ${force ? "yes" : "no"}`);

  const [areas, users, teams, incidents] = await Promise.all([
    readHash(key("fiberstar:areas")),
    readHash(key("fiberstar:users")),
    readHash(key("fiberstar:teams")),
    readHash(key("fiberstar:incidents")),
  ]);

  const A = areas.map(normArea).filter((r) => r.id);
  const U = users.map(normUser).filter((r) => r.id && r.username);
  const T = teams.map(normTeam).filter((r) => r.id && r.code);
  const I = incidents.map(normIncident).filter((r) => r.id);

  summarize("areas", A); summarize("users", U); summarize("teams", T); summarize("incidents", I);

  // Validation / relation checks (no sensitive content)
  const areaIds = new Set(A.map((a) => a.id));
  const unknownUserAreas = U.flatMap((u) => JSON.parse(u.area_ids)).filter((id) => id && !areaIds.has(id));
  const unknownTeamAreas = T.map((t) => t.area_id).filter((id) => id && !areaIds.has(id));
  const unknownIncidentAreas = I.map((i) => i.area_id).filter((id) => id && !areaIds.has(id));
  const teamAreaByCode = new Map();
  for (const t of T) {
    const code = t.code.trim().toLowerCase();
    if (!code || !t.area_id) continue;
    const prev = teamAreaByCode.get(code);
    if (prev && prev !== t.area_id) console.warn(`WARN: team code collision across areas for code=${t.code} (ambiguous); rows kept, access not widened.`);
    else teamAreaByCode.set(code, t.area_id);
  }
  if (unknownUserAreas.length) console.warn(`WARN: ${unknownUserAreas.length} user area reference(s) not found in areas.`);
  if (unknownTeamAreas.length) console.warn(`WARN: ${unknownTeamAreas.length} team area reference(s) not found in areas.`);
  if (unknownIncidentAreas.length) console.warn(`WARN: ${unknownIncidentAreas.length} incident area reference(s) not found in areas.`);

  const client = await pool.connect();
  try {
    await client.query("begin");
    // Ensure target namespace doesn't silently mix by reporting existing counts.
    const counts = {};
    for (const table of ["areas", "users", "teams", "incidents"]) {
      const r = await client.query(`select count(*)::int as n from ${table} where namespace=$1`, [targetNamespace]);
      counts[table] = r.rows[0]?.n ?? 0;
    }
    console.log("Target existing rows:", counts);

    const stats = { inserted: 0, identical: 0, conflict: 0, updated: 0 };

    async function applyRows(table, rows, cols) {
      for (const row of rows) {
        const existing = await existingRow(client, table, row.id);
        if (!existing) {
          await upsert(client, table, ["namespace", ...cols], { namespace: targetNamespace, ...row });
          stats.inserted++;
          continue;
        }
        // Compare selected columns only.
        const normalizeVal = (v) => {
          if (v === null || v === undefined) return null;
          if (typeof v === "bigint") return Number(v);
          if (typeof v === "string" && /^-?\d+$/.test(v) && v.length > 0 && v.length < 16) return Number(v);
          if (typeof v === "object") return JSON.parse(JSON.stringify(v));
          return v;
        };
        const existingNorm = {};
        for (const c of cols) existingNorm[c] = normalizeVal(existing[c] ?? null);
        const rowNorm = {};
        for (const c of cols) rowNorm[c] = normalizeVal(row[c] ?? null);
        // normalize JSON/number/string shapes from pg
        const same = digest(existingNorm) === digest(rowNorm);
        if (same) { stats.identical++; continue; }
        if (!force) {
          stats.conflict++;
          console.warn(`WARN: ${table} id=${row.id} exists with different content; skipped (use --force to overwrite).`);
          continue;
        }
        await upsert(client, table, ["namespace", ...cols], { namespace: targetNamespace, ...row });
        stats.updated++;
      }
    }

    await applyRows("areas", A, ["id","code","name","active","created_at","updated_at"]);
    await applyRows("users", U, ["id","username","name","role","area_ids","active","must_set_password","password_hash","session_version","created_at","updated_at"]);
    await applyRows("teams", T, ["id","code","name","members","area","area_id","is_active","created_at","updated_at"]);
    await applyRows("incidents", I, ["id","area_id","created_by_id","created_by_name","updated_by_id","updated_by_name","kind","title","ticket","secondary_ticket","crt","location","address","device","port_pon","impact","pic","tim","contact","opened_at","target_at","resolved_at","sla_hours","raw_text","source","is_resolved","is_archived","archived_at","restored_at","is_paused","pause_started_at","paused_seconds","total_paused_seconds","hold_reason","hold_count","hold_history","complaints","action_items","notes","status","fiber_node","distribution_point","olts","problem_detail","coordinate","capacity","open_time_source","identitas","area","daerah","kategori","incident_ticket","ttr_customer","reopened_count","reopened_at","version","updated_at","ingested_at","activity"]);

    console.log("Result:", stats);
    if (apply) {
      await client.query("commit");
      console.log("APPLIED. Redis data was not modified.");
    } else {
      await client.query("rollback");
      console.log("DRY-RUN complete. No changes committed.");
    }
  } catch (e) {
    await client.query("rollback").catch(() => {});
    fail(e instanceof Error ? e.message : String(e));
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
