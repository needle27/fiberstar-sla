import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { Role, SessionUser } from "./types";
import { isRole } from "./users";

export const COOKIE = "fs_session";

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
  const payload = b64url(JSON.stringify({ ...user, v: 1 }));
  return `${payload}.${sign(payload)}`;
}

// Legacy token support (old single-password session)
export const legacyToken = () => createHmac("sha256", secret()).update("fiberstar-ok").digest("hex");

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  // legacy
  try {
    if (safeEqual(token, legacyToken())) {
      return { id: "legacy-admin", username: "admin", name: "Admin", role: "SUPER_ADMIN", area: "" };
    }
  } catch {
    // ignore
  }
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
    const data = JSON.parse(unb64url(payload)) as Partial<SessionUser>;
    if (typeof data.id !== "string" || typeof data.username !== "string" || !isRole(data.role)) return null;
    return {
      id: data.id,
      username: data.username,
      name: typeof data.name === "string" ? data.name : data.username,
      role: data.role as Role,
      area: typeof data.area === "string" ? data.area : "",
    };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  try {
    const v = (await cookies()).get(COOKIE)?.value;
    return verifySessionToken(v);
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
    maxAge: 60 * 60 * 24 * 30,
  };
}
