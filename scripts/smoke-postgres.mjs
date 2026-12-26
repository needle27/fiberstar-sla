#!/usr/bin/env node
/**
 * Local/staging smoke test against a running FiberStar SLA app using Postgres backend.
 * Uses synthetic data only. Does NOT print secrets.
 *
 * Env:
 *   BASE_URL=http://127.0.0.1:3000
 *   SMOKE_SUPERADMIN_PASSWORD=...
 *   SMOKE_PIC_PASSWORD=...
 *   SMOKE_LEADER_PASSWORD=...
 */
import assert from "node:assert/strict";

const base = process.env.BASE_URL || "http://127.0.0.1:3000";
const superPass = process.env.SMOKE_SUPERADMIN_PASSWORD;
const picPass = process.env.SMOKE_PIC_PASSWORD;
const leaderPass = process.env.SMOKE_LEADER_PASSWORD;
if (!superPass || !picPass || !leaderPass) {
  console.error("Set SMOKE_SUPERADMIN_PASSWORD, SMOKE_PIC_PASSWORD, SMOKE_LEADER_PASSWORD");
  process.exit(2);
}

function jar() {
  const m = new Map();
  return {
    add(setCookie) {
      if (!setCookie) return;
      const first = String(setCookie).split(";")[0];
      const i = first.indexOf("=");
      if (i > 0) m.set(first.slice(0, i), first.slice(i + 1));
    },
    header() { return [...m.entries()].map(([k,v]) => `${k}=${v}`).join("; "); },
  };
}

async function req(path, { method="GET", body, cookieJar, headers={} } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookieJar?.header() ? { cookie: cookieJar.header() } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.getSetCookie?.() ?? [];
  for (const c of set) cookieJar?.add(c);
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

async function login(username, password) {
  const cookieJar = jar();
  const r = await req("/api/login", { method: "POST", body: { username, password }, cookieJar });
  assert.equal(r.status, 200, `login ${username} failed: ${r.status}`);
  return cookieJar;
}

async function main() {
  const su = await login("superadmin", superPass);
  const me = await req("/api/me", { cookieJar: su });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.role, "SUPER_ADMIN");

  const areas = await req("/api/areas", { cookieJar: su });
  assert.equal(areas.status, 200);
  const activeAreaIds = areas.json.areas.filter((a) => a.active).map((a) => a.id);
  assert.deepEqual(activeAreaIds, ["jak1"]);

  const pic = await login("randi", picPass); // example seeded account
  const leader = await login("zaenal.arifin", leaderPass);
  const picAreas = await req("/api/areas", { cookieJar: pic });
  assert.deepEqual(picAreas.json.areas.map(a=>a.id), ["jak1"]);
  const leaderAreas = await req("/api/areas", { cookieJar: leader });
  assert.deepEqual(leaderAreas.json.areas.map(a=>a.id), ["jak1"]);

  const now = Date.now();
  const id = `smoke_${now}`;
  const ticket = {
    id, kind:"INCIDENT", title:"SMOKE TEST", ticket:`INC-SMOKE-${now}`, secondaryTicket:"", crt:"",
    location:"Jakarta", address:"", device:"", portPon:"", impact:1, pic:"Randi", tim:"", contact:"",
    openedAt: now - 60000, openTimeSource:"Manual", slaHours:4, status:"open", complaints:[], actionItems:[],
    rawText:"synthetic", isPaused:false, pausedSeconds:0, pauseStartedAt:null, isResolved:false, resolvedAt:null,
    isArchived:false, archivedAt:null, restoredAt:null, notes:"", version:1, createdAt:now, updatedAt:now,
  };

  const create = await req("/api/incidents", { method:"POST", body:{ incidents:[ticket], targetAreaId:"jak1" }, cookieJar: pic });
  assert.equal(create.status, 200);
  assert.deepEqual(create.json.conflicts, []);

  // same payload retry should not conflict/duplicate
  const retry = await req("/api/incidents", { method:"POST", body:{ incidents:[ticket], targetAreaId:"jak1" }, cookieJar: pic });
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.json.conflicts, []);

  // leader can edit jak1
  const edit = await req("/api/incidents", { method:"POST", body:{ incidents:[{...ticket, notes:"edited", version:2, updatedAt:Date.now()}] }, cookieJar: leader });
  assert.equal(edit.status, 200);
  assert.deepEqual(edit.json.conflicts, []);

  // stale version conflict
  const stale = await req("/api/incidents", { method:"POST", body:{ incidents:[{...ticket, notes:"stale", version:2, updatedAt:Date.now()}] }, cookieJar: leader });
  assert.equal(stale.status, 200);
  assert.equal(stale.json.conflicts.length, 1);

  // PIC cannot move ticket across areas by forging areaId
  const picMove = await req("/api/incidents", { method:"POST", body:{ incidents:[{...ticket, notes:"nope", areaId:"jak2", version:3, updatedAt:Date.now()}] }, cookieJar: pic });
  assert.equal(picMove.status, 403);

  // superadmin cannot create in unavailable area
  const badArea = await req("/api/incidents", { method:"POST", body:{ incidents:[{...ticket, id:`${id}_bad`, ticket:`INC-SMOKE-BAD-${now}`, version:1}], targetAreaId:"jak2" }, cookieJar: su });
  assert.equal(badArea.status, 400);

  // archive
  const del = await req("/api/incidents", { method:"DELETE", body:{ ids:[id] }, cookieJar: su });
  assert.equal(del.status, 200);

  console.log("SMOKE OK (synthetic).");
}

main().catch((e) => { console.error(e.message); process.exit(1); });
