import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { Role, SessionUser } from "./types";
import { isRole } from "./users";
import { getUserById } from "./store";

export const COOKIE = "fs_session";
/** Batas idle sesi: 24 jam sejak aktivitas terakhir. */
export const SESSION_IDLE_SECONDS = 60 * 60 * 24;
export const SESSION_IDLE_MS = SESSION_IDLE_SECONDS * 1000;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET is not set");
  return s;
}

function b64url(s: string) {
  return Buffer.from(s).toString("base64url");
}
function unb64url(s: string) {
  return Buffer.from(s, "base64url").toString("utf8");
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createSessionToken(user: SessionUser) {
  const payload = b64url(JSON.stringify({ ...user, v: 1, exp: Date.now() + SESSION_IDLE_MS }));
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  let expected: string;
  try {
    expected = sign(payload);
  } catch {
    return null;
  }
  if (!safeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(unb64url(payload)) as Partial<SessionUser> & { exp?: unknown };
    if (typeof data.id !== "string" || typeof data.username !== "string" || !isRole(data.role)) return null;
    if (typeof data.exp !== "number" || !Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
    return {
      id: data.id,
      username: data.username,
      name: typeof data.name === "string" ? data.name : data.username,
      role: data.role as Role,
      areaIds: Array.isArray(data.areaIds) ? data.areaIds.filter((id): id is string => typeof id === "string") : [],
      sessionVersion: typeof data.sessionVersion === "number" ? data.sessionVersion : 0,
    };
  } catch {
    return null;
  }
}

export async function getSession(opts?: { allowMustSetPassword?: boolean }): Promise<SessionUser | null> {
  try {
    const v = (await cookies()).get(COOKIE)?.value;
    const tokenUser = verifySessionToken(v);
    if (!tokenUser) return null;
    // Reload role/area/active state from storage so a deactivated user or changed role
    // cannot keep using stale permissions embedded in an old cookie.
    const current = await getUserById(tokenUser.id);
    if (!current || !current.active || (tokenUser.sessionVersion ?? 0) !== (current.sessionVersion ?? 0)) return null;
    const mustSetPassword = current.mustSetPassword === true && current.role !== "SUPER_ADMIN";
    if (mustSetPassword && !opts?.allowMustSetPassword) return null;
    return {
      id: current.id,
      username: current.username,
      name: current.name,
      role: current.role,
      areaIds: current.areaIds,
      sessionVersion: current.sessionVersion,
      mustSetPassword,
    };
  } catch {
    return null;
  }
}

export async function isAuthed() {
  return (await getSession()) !== null;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_IDLE_SECONDS,
  };
}
