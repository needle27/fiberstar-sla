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
 *   SOURCE_NAMESPACE (Redis key prefix; "" or "none" for legacy Production keys `fiberstar:*`)
 *   TARGET_NAMESPACE (Postgres `namespace` column, e.g. "preview" or "production")
 *   REDIS_NAMESPACE / DATA_NAMESPACE / VERCEL_ENV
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

function env(name) {
  const v = process.env[name];
  return typeof v === "string" && v.trim() ? v.trim() : "";
}
function redact(msg) {
  return String(msg)
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "postgresql://[REDACTED]")
    .replace(/https?:\/\/[^\s"']+\.upstash\.io[^\s"']*/gi, "https://[REDACTED].upstash.io");
}
function fail(msg) {
  console.error(`ERROR: ${redact(msg)}`);
  process.exit(1);
}
function resolveSourceNamespace() {
  if (Object.prototype.hasOwnProperty.call(process.env, "SOURCE_NAMESPACE")) {
    const raw = (process.env.SOURCE_NAMESPACE ?? "").trim();
    if (!raw || raw === "none" || raw === "(none)" || raw === "root") return "";
    return raw;
  }
  return env("REDIS_NAMESPACE") || (process.env.VERCEL_ENV === "preview" ? "preview" : "");
}
function nsDefault() {
  const explicit = env("DATA_NAMESPACE") || env("REDIS_NAMESPACE");
  if (explicit) return explicit;
  if (process.env.VERCEL_ENV === "preview") return "preview";
  if (process.env.VERCEL_ENV === "production") return "production";
  return process.env.NODE_ENV === "production" ? "production" : "dev";
}

const sourceNamespace = resolveSourceNamespace();
const targetNamespace = env("TARGET_NAMESPACE") || nsDefault();
const key = (k) => (sourceNamespace ? `${sourceNamespace}:${k}` : k);

const redisUrl = env("UPSTASH_REDIS_REST_URL") || env("KV_REST_API_URL");
const redisToken = env("UPSTASH_REDIS_REST_TOKEN") || env("KV_REST_API_TOKEN");
const databaseUrl = env("DATABASE_URL");
if (!redisUrl || !redisToken) fail("Missing Upstash Redis REST env vars (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).");
if (!databaseUrl) fail("Missing DATABASE_URL.");

const redis = new Redis({ url: redisUrl, token: redisToken });
const ssl =
  process.env.DATABASE_SSL === "false"
    ? false
    : /supabase\.(co|com)/.test(databaseUrl) || process.env.VERCEL === "1"
      ? { rejectUnauthorized: false }
      : false;
const pool = new pg.Pool({ connectionString: databaseUrl, ssl, max: 2, connectionTimeoutMillis: 10_000 });

function parseItem(v) {
  if (!v) return null;
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v;
}
async function readHash(redisKeyName) {
  const map = await redis.hgetall(redisKeyName);
  if (!map || typeof map !== "object") return [];
  return Object.values(map).map(parseItem).filter(Boolean);
}

function canonicalize(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.map(canonicalize);
  if (typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canonicalize(v[k]);
    return out;
  }
  return v;
}
function digest(obj) {
  return createHash("sha256").update(JSON.stringify(canonicalize(obj))).digest("hex");
}
function summarize(name, rows) {
  console.log(`${name}: ${rows.length} row(s)`);
}

function asArray(v) {
  return Array.isArray(v) ? v : [];
}
function normArea(a) {
  return {
    id: String(a.id ?? "").trim(),
    code: String(a.code ?? "").trim(),
    name: String(a.name ?? "").trim(),
    active: a.active !== false,
    created_at: Number(a.createdAt ?? a.created_at ?? Date.now()),
    updated_at: Number(a.updatedAt ?? a.updated_at ?? Date.now()),
  };
}
function normUser(u) {
  return {
    id: String(u.id ?? "").trim(),
    username: String(u.username ?? "").trim().toLowerCase(),
    name: String(u.name ?? ""),
    role: String(u.role ?? "PIC_AREA"),
    area_ids: JSON.stringify(asArray(u.areaIds ?? u.area_ids)),
    active: !!u.active,
    must_set_password: !!(u.mustSetPassword ?? u.must_set_password),
    password_hash: String(u.passwordHash ?? u.password_hash ?? ""),
    session_version: Number(u.sessionVersion ?? u.session_version ?? 0),
    created_at: Number(u.createdAt ?? u.created_at ?? Date.now()),
    updated_at: Number(u.updatedAt ?? u.updated_at ?? Date.now()),
  };
}
function normTeam(t, areaCodeToId) {
  const rawArea = String(t.area ?? "").trim();
  const explicitAreaId = t.areaId ?? t.area_id ?? null;
  const derivedAreaId =
    explicitAreaId ||
    (rawArea ? areaCodeToId.get(rawArea.toLowerCase()) ?? null : null);
  return {
    id: String(t.id ?? "").trim(),
    code: String(t.code ?? "").trim(),
    name: String(t.name ?? ""),
    members: String(t.members ?? ""),
    area: rawArea,
    area_id: derivedAreaId ? String(derivedAreaId) : null,
    is_active: t.isActive !== false && t.is_active !== false,
    created_at: Number(t.createdAt ?? t.created_at ?? Date.now()),
    updated_at: Number(t.updatedAt ?? t.updated_at ?? Date.now()),
  };
}
function normIncident(i, unambiguousTeamAreaByCode) {
  const n = (v, d = null) => (v === undefined ? d : v);
  const tim = String(i.tim ?? "");
  const explicitAreaId = n(i.areaId ?? i.area_id, null);
  const inferredAreaId =
    !explicitAreaId && tim.trim()
      ? unambiguousTeamAreaByCode.get(tim.trim().toLowerCase()) ?? null
      : null;
  let areaId = explicitAreaId ? String(explicitAreaId) : inferredAreaId;
  if (areaId === "jak1" || areaId === "jak2") areaId = "jkt";
  return {
    row: {
      id: String(i.id ?? "").trim(),
      area_id: areaId,
      created_by_id: n(i.createdById, null),
      created_by_name: n(i.createdByName, null),
      updated_by_id: n(i.updatedById, null),
      updated_by_name: n(i.updatedByName, null),
      kind: String(i.kind ?? "INCIDENT"),
      title: String(i.title ?? ""),
      ticket: String(i.ticket ?? ""),
      secondary_ticket: String(i.secondaryTicket ?? ""),
      crt: String(i.crt ?? ""),
      location: String(i.location ?? ""),
      address: String(i.address ?? ""),
      device: String(i.device ?? ""),
      port_pon: String(i.portPon ?? ""),
      impact: Number(i.impact ?? 0),
      pic: String(i.pic ?? ""),
      tim,
      contact: String(i.contact ?? ""),
      opened_at: Number(i.openedAt ?? 0),
      target_at: null,
      resolved_at: n(i.resolvedAt, null),
      sla_hours: Number(i.slaHours ?? 0),
      raw_text: String(i.rawText ?? ""),
      source: String(i.source ?? "paste"),
      is_resolved: !!i.isResolved,
      is_archived: !!i.isArchived,
      archived_at: n(i.archivedAt, null),
      restored_at: n(i.restoredAt, null),
      is_paused: !!i.isPaused,
      pause_started_at: n(i.pauseStartedAt, null),
      paused_seconds: Number(i.pausedSeconds ?? 0),
      total_paused_seconds: Number(i.totalPausedSeconds ?? i.pausedSeconds ?? 0),
      hold_reason: String(i.holdReason ?? ""),
      hold_count: Number(i.holdCount ?? (Array.isArray(i.holdHistory) ? i.holdHistory.length : 0)),
      hold_history: JSON.stringify(asArray(i.holdHistory)),
      complaints: JSON.stringify(asArray(i.complaints)),
      action_items: JSON.stringify(asArray(i.actionItems)),
      notes: String(i.notes ?? ""),
      status: String(i.status ?? ""),
      fiber_node: String(i.fiberNode ?? ""),
      distribution_point: String(i.distributionPoint ?? ""),
      olts: JSON.stringify(asArray(i.olts)),
      problem_detail: String(i.problemDetail ?? ""),
      coordinate: String(i.coordinate ?? ""),
      capacity: String(i.capacity ?? ""),
      open_time_source: String(i.openTimeSource ?? ""),
      identitas: String(i.identitas ?? ""),
      area: String(i.area ?? ""),
      daerah: String(i.daerah ?? ""),
      kategori: String(i.kategori ?? ""),
      incident_ticket: String(i.incidentTicket ?? ""),
      ttr_customer: n(i.ttrCustomer, null),
      reopened_count: Number(i.reopenedCount ?? 0),
      reopened_at: n(i.reopenedAt, null),
      version: Number(i.version ?? 0),
      updated_at: Number(i.updatedAt ?? Date.now()),
      ingested_at: Number(i.ingestedAt ?? i.createdAt ?? Date.now()),
      activity: JSON.stringify(asArray(i.activity)),
    },
    inferredFromTeam: Boolean(!explicitAreaId && inferredAreaId),
  };
}

const JSONB_COLS = new Set(["area_ids", "hold_history", "complaints", "action_items", "olts", "activity"]);
const NUM_COLS = new Set([
  "created_at", "updated_at", "session_version", "impact", "opened_at", "target_at", "resolved_at",
  "sla_hours", "archived_at", "restored_at", "pause_started_at", "paused_seconds", "total_paused_seconds",
  "hold_count", "ttr_customer", "reopened_count", "reopened_at", "version", "ingested_at",
]);

function normalizeColumnValue(col, v) {
  if (v === null || v === undefined) return null;
  if (JSONB_COLS.has(col)) {
    if (typeof v === "string") {
      try {
        return canonicalize(JSON.parse(v));
      } catch {
        return v;
      }
    }
    return canonicalize(v);
  }
  if (NUM_COLS.has(col)) {
    const num = typeof v === "number" ? v : Number(v);
    return Number.isFinite(num) ? num : null;
  }
  return v;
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
  const redisKeys = [
    key("fiberstar:areas"),
    key("fiberstar:users"),
    key("fiberstar:teams"),
    key("fiberstar:incidents"),
  ];
  console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN"}`);
  console.log(`Source namespace: ${sourceNamespace || "(none — unprefixed Production Redis keys)"}`);
  console.log(`Redis keys: ${redisKeys.join(", ")}`);
  console.log(`Target Postgres namespace: ${targetNamespace}`);
  console.log(`Force overwrite different rows: ${force ? "yes" : "no"}`);

  let areas;
  let users;
  let teams;
  let incidents;
  try {
    [areas, users, teams, incidents] = await Promise.all(redisKeys.map(readHash));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/max requests limit exceeded|quota|too many requests|429/i.test(msg)) {
      fail(`UPSTASH_QUOTA_EXCEEDED: Upstash rejected Redis read (${msg}). Open/increase the Upstash limit and retry.`);
    }
    fail(`Failed reading from Upstash Redis: ${msg}`);
  }

  if (sourceNamespace === "production" && !areas.length && !users.length && !teams.length && !incidents.length) {
    console.warn(
      'WARN: All 4 keys under SOURCE_NAMESPACE="production" are empty. Legacy Production Redis keys had NO prefix — use SOURCE_NAMESPACE="" (or SOURCE_NAMESPACE=none) to read fiberstar:*.',
    );
  }

  const client = await pool.connect();
  try {
    await client.query("begin");

    const counts = {};
    for (const table of ["areas", "users", "teams", "incidents"]) {
      const r = await client.query(`select count(*)::int as n from ${table} where namespace=$1`, [targetNamespace]);
      counts[table] = r.rows[0]?.n ?? 0;
    }
    console.log("Target existing rows:", counts);

    const existingAreasRes = await client.query(`select id, code from areas where namespace=$1`, [targetNamespace]);
    const existingUsersRes = await client.query(`select id, lower(username) as username_lc from users where namespace=$1`, [targetNamespace]);
    const existingTeamsRes = await client.query(`select id, area_id, lower(code) as code_lc from teams where namespace=$1`, [targetNamespace]);

    const A = areas.map(normArea).filter((r) => r.id && r.code);
    // Map legacy JAK1/JAK2 to merged Jakarta Raya (JKT).
    const areaCodeToId = new Map([
      ["jak1", "jkt"],
      ["jak2", "jkt"],
      ["jkt", "jkt"],
      ["jakarta raya", "jkt"],
    ]);
    for (const a of existingAreasRes.rows) areaCodeToId.set(String(a.code).toLowerCase(), String(a.id));
    for (const a of A) {
      const code = a.code.toLowerCase();
      if (code === "jak1" || code === "jak2") { areaCodeToId.set(code, "jkt"); continue; }
      areaCodeToId.set(code, a.id);
    }

    const U = users.map(normUser).filter((r) => r.id && r.username).map((u) => {
      const ids = Array.from(new Set((JSON.parse(u.area_ids) || []).map((id) => (id === "jak1" || id === "jak2" ? "jkt" : id))));
      return { ...u, area_ids: JSON.stringify(ids) };
    });
    const T = teams.map((t) => normTeam(t, areaCodeToId)).filter((r) => r.id && r.code).map((t) => ({
      ...t,
      area_id: t.area_id === "jak1" || t.area_id === "jak2" ? "jkt" : t.area_id,
    }));

    // Bootstrap Jakarta Raya area when referenced / when migrating legacy areas.
    const existingAreaIds = new Set([...existingAreasRes.rows.map((a) => String(a.id)), ...A.map((a) => a.id)]);
    const now = Date.now();
    const std = { id: "jkt", code: "JKT", name: "Jakarta Raya", active: true, created_at: now, updated_at: now };
    const referenced =
      T.some((t) => t.area_id === std.id) ||
      U.some((u) => JSON.parse(u.area_ids).includes(std.id)) ||
      incidents.some((i) => {
        const aid = String(i.areaId ?? i.area_id ?? "").toLowerCase();
        return aid === "jkt" || aid === "jak1" || aid === "jak2";
      }) ||
      A.some((a) => ["jak1", "jak2"].includes(String(a.id).toLowerCase()));
    if (referenced && !existingAreaIds.has(std.id)) {
      A.push(std);
      existingAreaIds.add(std.id);
      console.log(`INFO: Bootstrapping merged area "${std.id}" (${std.code}) for Jakarta Raya.`);
    }
    // Drop legacy jak1/jak2 area rows from the migrated set (incidents/users/teams remapped to jkt).
    for (let i = A.length - 1; i >= 0; i--) {
      if (["jak1", "jak2"].includes(String(A[i].id).toLowerCase())) A.splice(i, 1);
    }

    // Build unambiguous team code -> area_id map (same rule as app/api/incidents/route.ts).
    const teamAreasByCode = new Map();
    for (const t of [...existingTeamsRes.rows.map((r) => ({ code: r.code_lc, area_id: r.area_id })), ...T]) {
      const code = String(t.code ?? "").trim().toLowerCase();
      if (!code || !t.area_id) continue;
      if (!teamAreasByCode.has(code)) teamAreasByCode.set(code, new Set());
      teamAreasByCode.get(code).add(String(t.area_id));
    }
    const unambiguousTeamAreaByCode = new Map();
    for (const [code, set] of teamAreasByCode.entries()) {
      if (set.size === 1) {
        const onlyArea = [...set][0];
        if (existingAreaIds.has(onlyArea)) unambiguousTeamAreaByCode.set(code, onlyArea);
      } else if (set.size > 1) {
        console.warn(`WARN: team code collision across areas for code="${code}" (ambiguous); rows kept, access not widened.`);
      }
    }

    let inferredIncidentAreas = 0;
    const I = [];
    for (const raw of incidents) {
      const { row, inferredFromTeam } = normIncident(raw, unambiguousTeamAreaByCode);
      if (!row.id) continue;
      if (inferredFromTeam) inferredIncidentAreas++;
      I.push(row);
    }

    summarize("source areas", A);
    summarize("source users", U);
    summarize("source teams", T);
    summarize("source incidents", I);

    // Validation / relation checks (no sensitive content)
    const unknownUserAreas = U.flatMap((u) => JSON.parse(u.area_ids)).filter((id) => id && !existingAreaIds.has(id));
    const unknownTeamAreas = [];
    for (const t of T) {
      if (t.area_id && !existingAreaIds.has(t.area_id)) {
        unknownTeamAreas.push(t.area_id);
        // Prevent FK failure on unknown area reference; do not widen access.
        t.area_id = null;
      }
    }
    const unknownIncidentAreas = [];
    for (const i of I) {
      if (i.area_id && !existingAreaIds.has(i.area_id)) {
        unknownIncidentAreas.push(i.area_id);
        i.area_id = null;
      }
    }
    const unscopedTeams = T.filter((t) => !t.area_id).length;
    const unscopedIncidents = I.filter((i) => !i.area_id).length;

    if (inferredIncidentAreas) {
      console.log(`INFO: ${inferredIncidentAreas} legacy incident(s) mapped unambiguously to area_id via team code.`);
    }
    if (unscopedTeams) {
      console.warn(`WARN: ${unscopedTeams} team(s) have no area_id (ambiguous/unassigned; visible only to SUPER_ADMIN).`);
    }
    if (unscopedIncidents) {
      console.warn(`WARN: ${unscopedIncidents} incident(s) have no area_id (ambiguous/unassigned; visible only to SUPER_ADMIN).`);
    }
    if (unknownUserAreas.length) console.warn(`WARN: ${unknownUserAreas.length} user area reference(s) not found in areas.`);
    if (unknownTeamAreas.length) console.warn(`WARN: ${unknownTeamAreas.length} unknown team area reference(s) cleared to null.`);
    if (unknownIncidentAreas.length) console.warn(`WARN: ${unknownIncidentAreas.length} unknown incident area reference(s) cleared to null.`);

    // Track secondary unique indexes to catch collisions even in DRY-RUN.
    const areaIdByCodeLc = new Map(existingAreasRes.rows.map((r) => [String(r.code).toLowerCase(), String(r.id)]));
    const userIdByUsernameLc = new Map(existingUsersRes.rows.map((r) => [String(r.username_lc), String(r.id)]));
    const teamIdByAreaCode = new Map(
      existingTeamsRes.rows
        .filter((r) => r.area_id)
        .map((r) => [`${r.area_id}::${r.code_lc}`, String(r.id)]),
    );

    const stats = { inserted: 0, identical: 0, conflict: 0, updated: 0 };
    const tableStats = {
      areas: { inserted: 0, identical: 0, conflict: 0, updated: 0 },
      users: { inserted: 0, identical: 0, conflict: 0, updated: 0 },
      teams: { inserted: 0, identical: 0, conflict: 0, updated: 0 },
      incidents: { inserted: 0, identical: 0, conflict: 0, updated: 0 },
    };

    function secondaryCollision(table, row) {
      if (table === "areas") {
        const owner = areaIdByCodeLc.get(row.code.toLowerCase());
        if (owner && owner !== row.id) return `code="${row.code}" already belongs to area id=${owner}`;
      } else if (table === "users") {
        const owner = userIdByUsernameLc.get(row.username.toLowerCase());
        if (owner && owner !== row.id) return `username="${row.username}" already belongs to user id=${owner}`;
      } else if (table === "teams" && row.area_id) {
        const k = `${row.area_id}::${row.code.toLowerCase()}`;
        const owner = teamIdByAreaCode.get(k);
        if (owner && owner !== row.id) return `(area_id=${row.area_id}, code="${row.code}") already belongs to team id=${owner}`;
      }
      return null;
    }
    function recordSecondaryIndex(table, row) {
      if (table === "areas") areaIdByCodeLc.set(row.code.toLowerCase(), row.id);
      else if (table === "users") userIdByUsernameLc.set(row.username.toLowerCase(), row.id);
      else if (table === "teams" && row.area_id) teamIdByAreaCode.set(`${row.area_id}::${row.code.toLowerCase()}`, row.id);
    }

    async function applyRows(table, rows, cols) {
      for (const row of rows) {
        const uniqErr = secondaryCollision(table, row);
        if (uniqErr) {
          stats.conflict++;
          tableStats[table].conflict++;
          console.warn(`WARN: ${table} id=${row.id} skipped due to unique constraint collision (${uniqErr}).`);
          continue;
        }

        const existing = await existingRow(client, table, row.id);
        if (!existing) {
          await upsert(client, table, ["namespace", ...cols], { namespace: targetNamespace, ...row });
          recordSecondaryIndex(table, row);
          stats.inserted++;
          tableStats[table].inserted++;
          continue;
        }

        const existingNorm = {};
        const rowNorm = {};
        for (const c of cols) {
          existingNorm[c] = normalizeColumnValue(c, existing[c] ?? null);
          rowNorm[c] = normalizeColumnValue(c, row[c] ?? null);
        }
        const same = digest(existingNorm) === digest(rowNorm);
        if (same) {
          stats.identical++;
          tableStats[table].identical++;
          continue;
        }
        if (!force) {
          stats.conflict++;
          tableStats[table].conflict++;
          if (table === "users") {
            const srcAreas = normalizeColumnValue("area_ids", row.area_ids);
            const tgtAreas = normalizeColumnValue("area_ids", existing.area_ids);
            console.warn(
              `WARN: users id=${row.id} (username=${row.username}, role=${row.role}) differs — skipped:\n` +
              `      source(redis):   active=${row.active}, has_password=${Boolean(row.password_hash)}, must_set_password=${row.must_set_password}, areas=${JSON.stringify(srcAreas)}\n` +
              `      target(preview): active=${Boolean(existing.active)}, has_password=${Boolean(existing.password_hash)}, must_set_password=${Boolean(existing.must_set_password)}, areas=${JSON.stringify(tgtAreas)}`,
            );
          } else {
            console.warn(`WARN: ${table} id=${row.id} exists with different content; skipped (use --force to overwrite).`);
          }
          continue;
        }
        await upsert(client, table, ["namespace", ...cols], { namespace: targetNamespace, ...row });
        recordSecondaryIndex(table, row);
        stats.updated++;
        tableStats[table].updated++;
      }
    }

    await applyRows("areas", A, ["id", "code", "name", "active", "created_at", "updated_at"]);
    await applyRows("users", U, ["id", "username", "name", "role", "area_ids", "active", "must_set_password", "password_hash", "session_version", "created_at", "updated_at"]);
    await applyRows("teams", T, ["id", "code", "name", "members", "area", "area_id", "is_active", "created_at", "updated_at"]);
    await applyRows("incidents", I, [
      "id", "area_id", "created_by_id", "created_by_name", "updated_by_id", "updated_by_name", "kind", "title",
      "ticket", "secondary_ticket", "crt", "location", "address", "device", "port_pon", "impact", "pic", "tim",
      "contact", "opened_at", "target_at", "resolved_at", "sla_hours", "raw_text", "source", "is_resolved",
      "is_archived", "archived_at", "restored_at", "is_paused", "pause_started_at", "paused_seconds",
      "total_paused_seconds", "hold_reason", "hold_count", "hold_history", "complaints", "action_items",
      "notes", "status", "fiber_node", "distribution_point", "olts", "problem_detail", "coordinate", "capacity",
      "open_time_source", "identitas", "area", "daerah", "kategori", "incident_ticket", "ttr_customer",
      "reopened_count", "reopened_at", "version", "updated_at", "ingested_at", "activity",
    ]);

    console.log("Per-table summary:", tableStats);
    console.log("Total result:", stats);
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
