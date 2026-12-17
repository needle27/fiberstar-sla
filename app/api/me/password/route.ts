import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { clearFailures, recordFailure, tooManyAttempts } from "@/lib/rate-limit";
import { getUserById, upsertUsers } from "@/lib/store";
import { hashPassword, normalizeUser, verifyPassword } from "@/lib/users";

export const dynamic = "force-dynamic";

const ipOf = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

/** Self-service password change: any active user can change their own password
 *  after proving the current one. No email/SMTP or Supabase Auth involved.
 *  Also used for mandatory first-login password change (except superadmin). */
export async function POST(req: Request) {
  const session = await getSession({ allowMustSetPassword: true });
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Separate bucket from login so password attempts cannot lock out login (and vice versa).
  const limiterKey = `pw:${ipOf(req)}`;
  try {
    if (await tooManyAttempts(limiterKey)) {
      return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });
    }
  } catch {
    return NextResponse.json({ error: "Service temporarily unavailable. Try again." }, { status: 503 });
  }

  const body = (await req.json().catch(() => ({}))) as { currentPassword?: string; newPassword?: string };
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  if (newPassword.length < 8) {
    return NextResponse.json({ error: "New password must be at least 8 characters." }, { status: 400 });
  }
  if (newPassword === currentPassword) {
    return NextResponse.json({ error: "New password must be different from the current password." }, { status: 400 });
  }

  try {
    const user = await getUserById(session.id);
    if (!user || !user.active || !verifyPassword(currentPassword, user.passwordHash)) {
      try { await recordFailure(limiterKey); } catch { /* limiter failure must not leak details */ }
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
    }

    await upsertUsers([normalizeUser({
      ...user,
      passwordHash: hashPassword(newPassword),
      mustSetPassword: false,
      sessionVersion: (user.sessionVersion ?? 0) + 1,
      updatedAt: Date.now(),
    })]);
    try { await clearFailures(limiterKey); } catch { /* best effort */ }

    // sessionVersion bump invalidates every existing session, including this one.
    // The client must send the user back to the login screen with the new password.
    return NextResponse.json({ ok: true, requireLogin: true });
  } catch {
    return NextResponse.json({ error: "Failed to save password. Try again." }, { status: 500 });
  }
}
