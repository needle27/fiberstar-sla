import { NextResponse } from "next/server";
import { COOKIE, createSessionToken, safeEqual, sessionCookieOptions } from "@/lib/auth";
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
        { error: "Too many attempts. Try again in a few minutes." },
        { status: 429 },
      );
    }
  } catch {
    // Redis bermasalah: izinkan percobaan login daripada mengunci semua orang.
  }

  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const password = typeof body.password === "string" ? body.password : "";
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";

  if (!process.env.SESSION_SECRET) {
    return NextResponse.json(
      { error: "Server not configured: set SESSION_SECRET." },
      { status: 500 },
    );
  }

  // Backward compat: if no username provided, treat as legacy single-password login (super admin)
  if (!username) {
    const expected = process.env.APP_PASSWORD;
    if (!expected) return NextResponse.json({ error: "Password login not configured" }, { status: 400 });
    if (!password || !safeEqual(password, expected)) {
      await recordFailure(ip).catch(() => {});
      return NextResponse.json({ error: "Wrong password" }, { status: 401 });
    }
    await ensureBootstrapUsers().catch(() => {});
    await clearFailures(ip).catch(() => {});
    const res = NextResponse.json({ ok: true, user: { id: "legacy-admin", username: "admin", name: "Admin", role: "SUPER_ADMIN", area: "" } });
    res.cookies.set(COOKIE, createSessionToken({ id: "legacy-admin", username: "admin", name: "Admin", role: "SUPER_ADMIN", area: "" }), sessionCookieOptions());
    return res;
  }

  if (!password) {
    await recordFailure(ip).catch(() => {});
    return NextResponse.json({ error: "Username and password required" }, { status: 400 });
  }

  await ensureBootstrapUsers();
  const user = await getUserByUsername(username);
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    await recordFailure(ip).catch(() => {});
    return NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
  }

  await clearFailures(ip).catch(() => {});
  const sessionUser = { id: user.id, username: user.username, name: user.name, role: user.role, area: user.area || "" };
  const res = NextResponse.json({ ok: true, user: toPublicUser(user) });
  res.cookies.set(COOKIE, createSessionToken(sessionUser), sessionCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
}
