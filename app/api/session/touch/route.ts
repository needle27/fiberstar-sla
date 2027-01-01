import { NextResponse } from "next/server";
import { COOKIE, createSessionToken, getSession, sessionCookieOptions } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Perpanjang sesi saat pengguna benar-benar beraktivitas. */
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, createSessionToken(session), sessionCookieOptions());
  return res;
}
