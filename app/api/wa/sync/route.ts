import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  if (session.role === "PIC_AREA") return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });

  const base = (process.env.WA_COLLECTOR_URL || "http://127.0.0.1:4010").replace(/\/+$/, "");
  const token = process.env.WA_COLLECTOR_TOKEN || "";
  try {
    const res = await fetch(`${base}/sync`, {
      method: "POST",
      headers: token ? { "x-collector-token": token } : {},
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (res.status === 401) return NextResponse.json({ error: "Akses collector ditolak." }, { status: 403 });
    if (!res.ok) return NextResponse.json({ error: "Collector gagal menyinkronkan pesan." }, { status: 502 });
    const data = (await res.json().catch(() => ({}))) as { lastSyncAt?: number | null };
    return NextResponse.json({ ok: true, lastSyncAt: data.lastSyncAt ?? null });
  } catch {
    return NextResponse.json({ error: "Collector belum berjalan atau tidak dapat dijangkau." }, { status: 503 });
  }
}
