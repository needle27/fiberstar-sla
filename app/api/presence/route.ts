import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { canManageUsers } from "@/lib/permissions";
import { listUserPresence, touchUserPresence } from "@/lib/store";

export const dynamic = "force-dynamic";
const ONLINE_WINDOW_MS = 90_000;

export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  const updated = await touchUserPresence(session.id, Date.now());
  if (!updated) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  return NextResponse.json({ ok: true });
}

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  if (!canManageUsers(session.role)) return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });

  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  const onlineUsers = (await listUserPresence(cutoff)).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  return NextResponse.json({ onlineUsers });
}
