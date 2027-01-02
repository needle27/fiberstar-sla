import { NextResponse } from "next/server";
import { forbidden, unauthorized, withSession } from "@/lib/api-helpers";
import { canManageUsers } from "@/lib/permissions";
import { listUserPresence, touchUserPresence } from "@/lib/store";

export const dynamic = "force-dynamic";
const ONLINE_WINDOW_MS = 90_000;

export const POST = withSession(async (session) => {
  const updated = await touchUserPresence(session.id, Date.now());
  if (!updated) return unauthorized();
  return NextResponse.json({ ok: true });
});

export const GET = withSession(async (session) => {
  if (!canManageUsers(session.role)) return forbidden();

  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  const onlineUsers = (await listUserPresence(cutoff)).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  return NextResponse.json({ onlineUsers });
});
