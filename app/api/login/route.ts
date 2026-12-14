import { NextResponse } from "next/server";
import { COOKIE, safeEqual, sessionToken } from "@/lib/auth";
import { clearFailures, recordFailure, tooManyAttempts } from "@/lib/rate-limit";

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

  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  const expected = process.env.APP_PASSWORD;
  if (!expected || !process.env.SESSION_SECRET) {
    return NextResponse.json(
      { error: "Server not configured: set APP_PASSWORD & SESSION_SECRET." },
      { status: 500 },
    );
  }
  if (typeof password !== "string" || !safeEqual(password, expected)) {
    await recordFailure(ip).catch(() => {});
    return NextResponse.json({ error: "Wrong password" }, { status: 401 });
  }

  await clearFailures(ip).catch(() => {});
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(COOKIE);
  return res;
}
