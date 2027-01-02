import { NextResponse } from "next/server";
import { badRequest, forbidden, withSession } from "@/lib/api-helpers";
import { ensureBootstrapUsers, listAreas, listUsers, upsertUsers } from "@/lib/store";
import { canManageUsers } from "@/lib/permissions";
import { hashPassword, isRole, normalizeUser, sanitizeUsername, toPublicUser } from "@/lib/users";
import type { Role, User } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = withSession(async (session) => {
  if (!canManageUsers(session.role)) return forbidden();
  await ensureBootstrapUsers();
  const users = (await listUsers()).filter((user) =>
    !["pic", "leader"].includes(user.username) &&
    (session.role === "SUPER_ADMIN" || user.areaIds.some((id) => session.areaIds.includes(id)))
  ).sort((a, b) => a.name.localeCompare(b.name));
  return NextResponse.json({ users: users.map(toPublicUser) });
});

export const POST = withSession(async (session, req) => {
  if (!canManageUsers(session.role)) return forbidden();
  await ensureBootstrapUsers();
  const body = (await req.json().catch(() => ({}))) as Partial<User> & { password?: string };
  const username = sanitizeUsername(body.username);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const role: Role = isRole(body.role) ? body.role : "PIC_AREA";
  const providedPassword = typeof body.password === "string" ? body.password : "";
  const password = providedPassword || "fiberstar2026";
  const areaIds = Array.isArray(body.areaIds) ? body.areaIds.filter((id): id is string => typeof id === "string") : [];
  if (!username || username.length < 3) return badRequest("Username minimal 3 karakter.");
  if (!name) return badRequest("Nama wajib diisi.");
  if (password.length < 8) return badRequest("Password minimal 8 karakter.");
  if (session.role !== "SUPER_ADMIN" && role !== "PIC_AREA") return forbidden();
  if (role === "PIC_AREA" && areaIds.length !== 1) return badRequest("Akun PIC harus memiliki tepat satu area.");
  if (role === "LEADER_AREA" && session.role !== "SUPER_ADMIN") return forbidden();
  if (session.role !== "SUPER_ADMIN" && areaIds.some((id) => !session.areaIds.includes(id))) return forbidden();
  const validAreas = new Set((await listAreas(null)).filter((area) => area.active).map((area) => area.id));
  if (areaIds.some((id) => !validAreas.has(id))) return badRequest("Area tidak valid.");
  if (role === "LEADER_AREA" && areaIds.length !== validAreas.size) return badRequest("Leader Area harus memiliki akses ke semua area operasional.");
  if (role === "SUPER_ADMIN" && areaIds.length) return badRequest("Superuser tidak dibatasi oleh area.");

  const existing = await listUsers();
  if (existing.some((user) => user.username === username)) return badRequest("Username sudah digunakan.", 409);
  const now = Date.now();
  const user = normalizeUser({
    username,
    name,
    role,
    areaIds: role === "SUPER_ADMIN" ? [] : areaIds,
    active: true,
    mustSetPassword: role !== "SUPER_ADMIN",
    passwordHash: hashPassword(password),
    createdAt: now,
    updatedAt: now,
  });
  await upsertUsers([user]);
  return NextResponse.json({ ok: true, user: toPublicUser(user) });
});

/** Superuser sets/resets an individual password and activates pending roster accounts. */
export const PATCH = withSession(async (session, req) => {
  if (session.role !== "SUPER_ADMIN") return forbidden();
  const body = (await req.json().catch(() => ({}))) as { id?: string; password?: string; active?: boolean };
  if (!body.id) return badRequest("ID pengguna wajib diisi.");
  const password = typeof body.password === "string" && body.password ? body.password : "fiberstar2026";
  if (password.length < 8) return badRequest("Password must be at least 8 characters.");
  const users = await listUsers();
  const target = users.find((user) => user.id === body.id);
  if (!target) return badRequest("Pengguna tidak ditemukan.", 404);
  if (["pic", "leader"].includes(target.username)) return forbidden();
  if (body.active === false && target.role === "SUPER_ADMIN" &&
      users.filter((user) => user.role === "SUPER_ADMIN" && user.active).length <= 1) {
    return badRequest("Tidak dapat menonaktifkan Superuser aktif terakhir.", 409);
  }
  const updated = normalizeUser({
    ...target,
    passwordHash: hashPassword(password),
    active: body.active ?? true,
    mustSetPassword: target.role !== "SUPER_ADMIN",
    sessionVersion: (target.sessionVersion ?? 0) + 1,
    updatedAt: Date.now(),
  });
  await upsertUsers([updated]);
  return NextResponse.json({ ok: true, user: toPublicUser(updated) });
});

/** Deactivate rather than hard-delete so user references/audit history remain valid. */
export const DELETE = withSession(async (session, req) => {
  if (session.role !== "SUPER_ADMIN") return forbidden();
  const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
  const ids = new Set(Array.isArray(body.ids) ? body.ids.map(String) : []);
  const users = await listUsers();
  const activeSuperusers = users.filter((user) => user.role === "SUPER_ADMIN" && user.active);
  const superusersToDeactivate = users.filter((user) => ids.has(user.id) && user.role === "SUPER_ADMIN" && user.active);
  if (activeSuperusers.length - superusersToDeactivate.length < 1) {
    return badRequest("Minimal satu Superuser aktif harus tersedia.", 409);
  }
  const updated = users.filter((user) => ids.has(user.id) && user.id !== session.id).map((user) => normalizeUser({
    ...user, active: false, sessionVersion: (user.sessionVersion ?? 0) + 1, updatedAt: Date.now(),
  }));
  if (updated.length) await upsertUsers(updated);
  return NextResponse.json({ ok: true, deactivated: updated.length });
});
