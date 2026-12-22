import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "crypto";
import type { Role, User, UserPublic } from "./types";

export const ROLES: Role[] = ["PIC_AREA", "LEADER_AREA", "SUPER_ADMIN"];

export function normalizeRole(v: unknown): Role {
  return ROLES.includes(v as Role) ? (v as Role) : "PIC_AREA";
}

export function isRole(v: unknown): v is Role {
  return ROLES.includes(v as Role);
}

export function sanitizeUsername(v: unknown) {
  return typeof v === "string" ? v.trim().toLowerCase().slice(0, 64) : "";
}

export function normalizeUser(u: Partial<User> & { area?: string }): User {
  const now = Date.now();
  const o = u as Partial<User> & Record<string, unknown>;
  const username = sanitizeUsername(o.username);
  const rawAreaIds = Array.isArray(o.areaIds)
    ? o.areaIds.filter((id): id is string => typeof id === "string")
    : typeof o.area === "string" && o.area.trim()
      ? [o.area.trim().toLowerCase()]
      : [];
  // Data lama kadang menyimpan area yang sama dua kali; simpan sekali saja agar label tidak dobel.
  const seenAreas = new Set<string>();
  const areaIds = rawAreaIds
    .map((id) => id.trim())
    .filter((id) => {
      const key = id.toLowerCase();
      if (!key || seenAreas.has(key)) return false;
      seenAreas.add(key);
      return true;
    });
  return {
    id: typeof o.id === "string" && u.id ? o.id : `usr_${randomUUID().slice(0, 8)}`,
    username,
    name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 80) : username || "User",
    role: normalizeRole(o.role),
    areaIds,
    active: typeof o.active === "boolean" ? o.active : true,
    mustSetPassword: o.mustSetPassword === true,
    sessionVersion: typeof o.sessionVersion === "number" ? o.sessionVersion : 0,
    passwordHash: typeof o.passwordHash === "string" ? o.passwordHash : "",
    lastSeenAt: typeof o.lastSeenAt === "number" && Number.isFinite(o.lastSeenAt) ? o.lastSeenAt : (o.lastSeenAt == null ? null : null),
    createdAt: typeof o.createdAt === "number" ? o.createdAt : now,
    updatedAt: typeof o.updatedAt === "number" ? o.updatedAt : now,
  };
}

export function toPublicUser(u: User): UserPublic {
  const { passwordHash: _ph, sessionVersion: _sv, ...rest } = u;
  return rest;
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  const [scheme, salt, hash] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const actual = Buffer.from(hash, "hex");
  const expected = scryptSync(password, salt, actual.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function canManageIncidents(role: Role) {
  return role === "PIC_AREA" || role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function canManageTeams(role: Role) {
  return role === "PIC_AREA" || role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function canViewKpi(_role: Role) {
  return true;
}

export function canManageUsers(role: Role) {
  return role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function canManageAllUsers(role: Role) {
  return role === "SUPER_ADMIN";
}

export function roleLabel(role: Role) {
  switch (role) {
    case "PIC_AREA": return "PIC Area";
    case "LEADER_AREA": return "Leader Area";
    case "SUPER_ADMIN": return "Superuser";
  }
}
