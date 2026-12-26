import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  if (session.role === "PIC_AREA") return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });

  const base = (process.env.WA_COLLECTOR_URL || "http://127.0.0.1:4010").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/status`, { signal: AbortSignal.timeout(2_000), cache: "no-store" });
    if (!res.ok) return NextResponse.json({ active: false, reason: "Collector tidak merespons." });
    const data = (await res.json()) as {
      connected?: boolean;
      groupName?: string;
      groupJid?: string | null;
      allowedSender?: string;
      areaId?: string;
      mode?: string;
      lastSyncAt?: number | null;
      lastError?: string | null;
      processedCount?: number;
    };
    return NextResponse.json({
      active: true,
      connected: !!data.connected,
      groupName: data.groupName || "",
      groupJid: !!data.groupJid,
      allowedSender: data.allowedSender || "",
      areaId: data.areaId || "jak1",
      mode: data.mode || "dry-run",
      lastSyncAt: data.lastSyncAt ?? null,
      lastError: data.lastError ?? null,
      processedCount: data.processedCount ?? 0,
      apiEnabled: !!process.env.WA_INGEST_TOKEN,
    });
  } catch {
    return NextResponse.json({ active: false, reason: "Collector belum berjalan atau tidak dapat dijangkau." });
  }
}
