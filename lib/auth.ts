import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

export const COOKIE = "fs_session";

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error("SESSION_SECRET belum diset");
  return s;
}

export const sessionToken = () => createHmac("sha256", secret()).update("fiberstar-ok").digest("hex");

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function isAuthed() {
  let token: string;
  try {
    token = sessionToken();
  } catch {
    return false; // SESSION_SECRET belum diset: anggap belum login, jangan sampai halaman error 500.
  }
  const v = (await cookies()).get(COOKIE)?.value;
  return !!v && safeEqual(v, token);
}
