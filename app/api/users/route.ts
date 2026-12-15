import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { deleteUsers, ensureBootstrapUsers, getUserByUsername, listUsers, upsertUsers } from "@/lib/store";
import { canManageUsers, canManageAllUsers, hashPassword, isRole, normalizeUser, sanitizeUsername, toPublicUser } from "@/lib/users";
import type { Role, User } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

function canCreateRole(actor: Role, target: Role) {
  if (actor === "SUPER_ADMIN") return true;
  if (actor === "LEADER_AREA") return target === "PIC_AREA" || target === "LEADER_AREA";
  return false;
}

export async function GET() {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageUsers(session.role)) return forbidden();
  await ensureBootstrapUsers();
  const users = (await listUsers()).sort((a, b) => a.name.localeCompare(b.name));
  // Leader can view users; all roles visible for simplicity
  return NextResponse.json({ users: users.map(toPublicUser) });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageUsers(session.role)) return forbidden();
  await ensureBootstrapUsers();

  const body = (await req.json().catch(() => ({}))) as Partial<User> & { password?: string; resetPassword?: string };
  const username = sanitizeUsername(body.username);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const role = (isRole(body.role) ? body.role : "PIC_AREA") as Role;
  const area = typeof body.area === "string" ? body.area.trim() : "";
  const active = typeof body.active === "boolean" ? body.active : true;
  const password = typeof body.password === "string" ? body.password : "";
  const resetPassword = typeof body.resetPassword === "string" ? body.resetPassword : "";

  if (!username || username.length < 3) return bad("Username minimal 3 karakter");
  if (!name) return bad("Nama wajib diisi");
  if (!canCreateRole(session.role, role)) return forbidden();

  const users = await listUsers();
  const existing = users.find((u) => u.username === username) || (typeof body.id === "string" ? users.find((u) => u.id === body.id) : null);

  // Create
  if (!existing) {
    if (password.length < 6) return bad("Password minimal 6 karakter");
    const now = Date.now();
    const user = normalizeUser({
      id: typeof body.id === "string" && body.id ? body.id : `usr_${Math.random().toString(36).slice(2, 10)}`,
      username,
      name,
      role,
      area,
      active,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    });
    await upsertUsers([user]);
    return NextResponse.json({ ok: true, user: toPublicUser(user) });
  }

  // Update
  if (session.role !== "SUPER_ADMIN") {
    // Leader: only can edit PIC/LEADER users, cannot change role to super admin, cannot edit super admin
    if (existing.role === "SUPER_ADMIN") return forbidden();
    if (!canCreateRole(session.role, role)) return forbidden();
  }

  const next = normalizeUser({
    ...existing,
    username: session.role === "SUPER_ADMIN" ? username : existing.username,
    name,
    role: session.role === "SUPER_ADMIN" ? role : role,
    area,
    active: session.role === "SUPER_ADMIN" ? active : existing.active,
    passwordHash: resetPassword ? (resetPassword.length < 6 ? "" : hashPassword(resetPassword)) : existing.passwordHash,
    updatedAt: Date.now(),
  });
  if (resetPassword && resetPassword.length < 6) return bad("Password baru minimal 6 karakter");
  await upsertUsers([next]);
  return NextResponse.json({ ok: true, user: toPublicUser(next) });
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageAllUsers(session.role)) return forbidden();
  const { ids } = (await req.json().catch(() => ({}))) as { ids?: string[] };
  const list = Array.isArray(ids) ? ids.map(String).filter((id) => id && id !== session.id) : [];
  if (list.length) await deleteUsers(list);
  return NextResponse.json({ ok: true });
}
