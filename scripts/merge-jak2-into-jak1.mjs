#!/usr/bin/env node
/**
 * Migrasi eksplisit JAK2 -> JAK1 (satu area, satu cakupan PIC/Leader).
 * Default DRY-RUN: hanya menghitung dan menampilkan rencana tanpa menulis.
 * Gunakan --apply untuk menulis; --deactivate-area untuk menonaktifkan baris areas jak2.
 * Tidak menjalankan DDL dan tidak menyentuh namespace lain.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import pg from "pg";

const args = new Set(process.argv.slice(2));
const nsArgIndex = process.argv.indexOf("--namespace");
const namespace = nsArgIndex >= 0 ? process.argv[nsArgIndex + 1] : process.env.DATA_NAMESPACE || process.env.REDIS_NAMESPACE || (process.env.VERCEL_ENV === "preview" ? "preview" : process.env.VERCEL_ENV === "production" ? "production" : "dev");
const apply = args.has("--apply");
const deactivateArea = args.has("--deactivate-area");
const backend = (process.env.STORAGE_BACKEND || (process.env.DATABASE_URL ? "postgres" : "file")).trim().toLowerCase();

if (!namespace) throw new Error("--namespace tidak boleh kosong");
if (backend === "redis") throw new Error("Backend redis belum didukung skrip ini; gunakan postgres atau file.");
if (backend !== "postgres" && backend !== "file") throw new Error(`Backend tidak didukung: ${backend}`);

function sslConfig(url) {
  if (process.env.DATABASE_SSL === "false") return false;
  if (process.env.DATABASE_SSL === "true") return { rejectUnauthorized: false };
  return /supabase\.(co|com)/.test(url) || process.env.VERCEL === "1" ? { rejectUnauthorized: false } : false;
}

function planTeamMerge(teams) {
  const jak1 = teams.filter((t) => t.area_id === "jak1");
  const jak2 = teams.filter((t) => t.area_id === "jak2");
  const byCode = new Map(jak1.map((t) => [String(t.code || "").trim().toLowerCase(), t]));
  const deleteIds = [];
  const winnerUpdates = [];
  const moveIds = [];

  for (const j2 of jak2) {
    const key = String(j2.code || "").trim().toLowerCase();
    const j1 = key ? byCode.get(key) : null;
    if (!j1) {
      moveIds.push(j2.id);
      continue;
    }
    const j1Updated = Number(j1.updated_at ?? 0);
    const j2Updated = Number(j2.updated_at ?? 0);
    // Basis aturan: pertahankan baris dengan updatedAt terbaru; tie → JAK1.
    if (j2Updated > j1Updated) {
      deleteIds.push(j1.id);
      byCode.set(key, j2);
      moveIds.push(j2.id);
      winnerUpdates.push({ id: j2.id, name: j2.name || j1.name, members: j2.members || j1.members, area_id: "jak1" });
    } else {
      deleteIds.push(j2.id);
      winnerUpdates.push({ id: j1.id, name: j1.name || j2.name, members: j1.members || j2.members });
    }
  }
  return { moveIds, deleteIds, winnerUpdates };
}

function planUserMerge(users) {
  const updates = [];
  for (const u of users) {
    const raw = Array.isArray(u.area_ids) ? u.area_ids : [];
    if (!raw.includes("jak2")) continue;
    const next = [...new Set(raw.map((a) => (a === "jak2" ? "jak1" : a)).filter(Boolean))];
    updates.push({ id: u.id, area_ids: next });
  }
  return updates;
}

async function runPostgres() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL tidak diset untuk backend postgres");
  const pool = new pg.Pool({ connectionString: url, ssl: sslConfig(url), max: 2, connectionTimeoutMillis: 10_000 });
  const client = await pool.connect();
  try {
    await client.query("begin");
    const [areas, incidents, teams, users] = await Promise.all([
      client.query("select id, code, active from areas where namespace=$1", [namespace]),
      client.query("select id from incidents where namespace=$1 and area_id='jak2'", [namespace]),
      client.query("select id, code, name, members, area_id, updated_at, is_active from teams where namespace=$1 and area_id in ('jak1','jak2')", [namespace]),
      client.query("select id, area_ids from users where namespace=$1", [namespace]),
    ]);

    const teamPlan = planTeamMerge(teams.rows);
    const userPlan = planUserMerge(users.rows);
    const hasJak2Area = areas.rows.some((a) => a.id === "jak2");
    const hasJak1Area = areas.rows.some((a) => a.id === "jak1");

    const summary = {
      namespace,
      backend: "postgres",
      mode: apply ? "APPLY" : "DRY-RUN",
      incidentsToMove: incidents.rows.length,
      teamsToMove: teamPlan.moveIds.length,
      duplicateTeamsToRemove: teamPlan.deleteIds.length,
      usersToUpdate: userPlan.length,
      jak1AreaMissing: !hasJak1Area,
      jak2AreaActive: hasJak2Area,
      deactivateJak2Area: deactivateArea && hasJak2Area,
    };
    console.log(JSON.stringify(summary, null, 2));
    if (!apply) {
      await client.query("rollback");
      return;
    }

    if (!hasJak1Area) {
      const now = Date.now();
      await client.query(
        "insert into areas (namespace, id, code, name, active, created_at, updated_at) values ($1,'jak1','JAK1','JAK1',true,$2,$2) on conflict (namespace, id) do nothing",
        [namespace, now],
      );
    }
    await client.query("update incidents set area_id='jak1' where namespace=$1 and area_id='jak2'", [namespace]);
    if (teamPlan.deleteIds.length) {
      await client.query("delete from teams where namespace=$1 and id = any($2::text[])", [namespace, teamPlan.deleteIds]);
    }
    if (teamPlan.moveIds.length) {
      await client.query("update teams set area_id='jak1' where namespace=$1 and id = any($2::text[])", [namespace, teamPlan.moveIds]);
    }
    for (const w of teamPlan.winnerUpdates) {
      await client.query("update teams set name=$3, members=$4 where namespace=$1 and id=$2", [namespace, w.id, w.name ?? "", w.members ?? ""]);
    }
    for (const u of userPlan) {
      await client.query("update users set area_ids=$3::jsonb where namespace=$1 and id=$2", [namespace, u.id, JSON.stringify(u.area_ids)]);
    }
    if (deactivateArea && hasJak2Area) {
      await client.query("update areas set active=false, updated_at=$3 where namespace=$1 and id='jak2'", [namespace, Date.now()]);
    }
    await client.query("commit");
    console.log("Migrasi selesai.");
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

async function readJson(file, fallback) {
  try {
    const text = await fs.readFile(file, "utf8");
    const value = JSON.parse(text);
    return Array.isArray(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

async function runFile() {
  const dir = path.join(process.cwd(), ".data");
  const [areas, incidents, teams, users] = await Promise.all([
    readJson(path.join(dir, "areas.json"), []),
    readJson(path.join(dir, "incidents.json"), []),
    readJson(path.join(dir, "teams.json"), []),
    readJson(path.join(dir, "users.json"), []),
  ]);
  const normalizeArea = (t) => (t && t.area_id ? t : { ...t, area_id: String(t?.area || "").toLowerCase() });
  const teamRows = teams.map(normalizeArea);
  const teamPlan = planTeamMerge(teamRows);
  const userRows = users.map((u) => ({ ...u, area_ids: Array.isArray(u.area_ids) ? u.area_ids : (Array.isArray(u.areaIds) ? u.areaIds : []) }));
  const userPlan = planUserMerge(userRows);
  const incidentsToMove = incidents.filter((i) => i.areaId === "jak2" || i.area_id === "jak2");
  const hasJak1Area = areas.some((a) => a.id === "jak1");
  const hasJak2Area = areas.some((a) => a.id === "jak2");

  console.log(JSON.stringify({
    namespace,
    backend: "file",
    mode: apply ? "APPLY" : "DRY-RUN",
    incidentsToMove: incidentsToMove.length,
    teamsToMove: teamPlan.moveIds.length,
    duplicateTeamsToRemove: teamPlan.deleteIds.length,
    usersToUpdate: userPlan.length,
    jak1AreaMissing: !hasJak1Area,
    jak2AreaActive: hasJak2Area,
    deactivateJak2Area: deactivateArea && hasJak2Area,
  }, null, 2));
  if (!apply) return;

  const deleteSet = new Set(teamPlan.deleteIds);
  const moveSet = new Set(teamPlan.moveIds);
  const winnerMap = new Map(teamPlan.winnerUpdates.map((w) => [w.id, w]));
  const nextTeams = teams
    .filter((t) => !deleteSet.has(t.id))
    .map((t) => {
      const w = winnerMap.get(t.id);
      return { ...t, ...(moveSet.has(t.id) ? { area: "jak1", area_id: "jak1" } : {}), ...(w ? { name: w.name, members: w.members } : {}) };
    });
  const nextUsers = users.map((u) => {
    const p = userPlan.find((x) => x.id === u.id);
    return p ? { ...u, areaIds: p.area_ids, area_ids: p.area_ids } : u;
  });
  const nextIncidents = incidents.map((i) => (i.areaId === "jak2" || i.area_id === "jak2" ? { ...i, areaId: "jak1", area_id: "jak1" } : i));
  let nextAreas = hasJak1Area ? areas : [...areas, { id: "jak1", code: "JAK1", name: "JAK1", active: true, createdAt: Date.now(), updatedAt: Date.now() }];
  if (deactivateArea) nextAreas = nextAreas.map((a) => (a.id === "jak2" ? { ...a, active: false } : a));

  await fs.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(dir, "teams.json"), JSON.stringify(nextTeams, null, 2)),
    fs.writeFile(path.join(dir, "users.json"), JSON.stringify(nextUsers, null, 2)),
    fs.writeFile(path.join(dir, "incidents.json"), JSON.stringify(nextIncidents, null, 2)),
    fs.writeFile(path.join(dir, "areas.json"), JSON.stringify(nextAreas, null, 2)),
  ]);
  console.log("Migrasi selesai.");
}

if (backend === "postgres") await runPostgres();
else await runFile();
