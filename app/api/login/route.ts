import { NextResponse } from "next/server";
import { COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { clearFailures, recordFailure, tooManyAttempts } from "@/lib/rate-limit";
import { ensureBootstrapUsers, getUserByUsername } from "@/lib/store";
import { verifyPassword, toPublicUser } from "@/lib/users";

const ipOf = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

export async function POST(req: Request) {
  const ip = ipOf(req);
  try {
    if (await tooManyAttempts(ip)) {
      return NextResponse.json(
        { error: "Terlalu banyak percobaan. Coba lagi beberapa menit." },
        { status: 429 },
      );
    }
  } catch {
    return NextResponse.json(
      { error: "Login sementara tidak tersedia. Coba lagi." },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const password = typeof body.password === "string" ? body.password : "";
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";

  if (!process.env.SESSION_SECRET) {
    return NextResponse.json(
      { error: "Server belum dikonfigurasi: SESSION_SECRET belum diisi." },
      { status: 500 },
    );
  }

  if (!username || !password) {
    try { await recordFailure(ip); } catch { return NextResponse.json({ error: "Login sementara tidak tersedia. Coba lagi." }, { status: 503 }); }
    return NextResponse.json({ error: "Username dan password wajib diisi." }, { status: 400 });
  }

  try {
    await ensureBootstrapUsers();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Penyimpanan akun belum dikonfigurasi." },
      { status: 500 },
    );
  }
  const user = await getUserByUsername(username);
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    try { await recordFailure(ip); } catch { return NextResponse.json({ error: "Login sementara tidak tersedia. Coba lagi." }, { status: 503 }); }
    return NextResponse.json({ error: "Username atau password salah." }, { status: 401 });
  }

  try { await clearFailures(ip); } catch { return NextResponse.json({ error: "Login sementara tidak tersedia. Coba lagi." }, { status: 503 }); }
  const mustSetPassword = user.mustSetPassword === true && user.role !== "SUPER_ADMIN";
  const sessionUser = {
    id: user.id, username: user.username, name: user.name, role: user.role,
    areaIds: user.areaIds, sessionVersion: user.sessionVersion ?? 0,
    mustSetPassword,
  };
  const res = NextResponse.json({ ok: true, user: toPublicUser(user), mustSetPassword });
  res.cookies.set(COOKIE, createSessionToken(sessionUser), sessionCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
}
