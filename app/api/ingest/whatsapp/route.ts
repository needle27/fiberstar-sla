import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { mergeIngestServer } from "@/lib/ingest";
import { parseAll } from "@/lib/parser";
import { listAreas, listIncidentsForServer, upsertIncidentsChecked, ValidationError } from "@/lib/store";
import type { Incident, SessionUser } from "@/lib/types";

export const dynamic = "force-dynamic";

const SYSTEM_ACTOR: SessionUser = {
  id: "sys_wa_ingest",
  username: "wa-ingest",
  name: "WhatsApp Ingest",
  role: "SUPER_ADMIN",
  areaIds: [],
  sessionVersion: 0,
};

function normalizePhone(raw: string) {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith("8")) digits = `62${digits}`;
  return digits;
}

function sameSecret(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const fail = (e: unknown) => {
  const message = e instanceof Error ? e.message : "Server error";
  if (e instanceof ValidationError) {
    const status = message === "Forbidden" ? 403 : 400;
    return NextResponse.json({ error: status === 403 ? "Akses ditolak." : message }, { status });
  }
  const status = message === "Forbidden" ? 403 : 500;
  return NextResponse.json({ error: status === 403 ? "Akses ditolak." : message }, { status });
};

const ticketKey = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, "").toUpperCase();
const realTicket = (v: unknown) => {
  const k = ticketKey(v);
  return k && k !== "-" ? k : "";
};

export async function POST(req: Request) {
  const configuredToken = process.env.WA_INGEST_TOKEN?.trim() || "";
  const configuredGroup = process.env.WA_GROUP_JID?.trim() || "";
  const areaId = (process.env.WA_AREA_ID || "jak1").trim().toLowerCase();
  if (!configuredToken || !configuredGroup) {
    return NextResponse.json({ error: "Ingest WhatsApp tidak aktif." }, { status: 404 });
  }

  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || !sameSecret(token, configuredToken)) {
    return NextResponse.json({ error: "Token tidak valid." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      sender?: unknown;
      groupJid?: unknown;
      messageId?: unknown;
      timestamp?: unknown;
      rawText?: unknown;
      areaId?: unknown;
    };
    const sender = String(body.sender ?? "");
    const groupJid = String(body.groupJid ?? "");
    const rawText = typeof body.rawText === "string" ? body.rawText : "";
    const expectedSender = `${normalizePhone(process.env.WA_ALLOWED_SENDER || "0819-5972-0275")}@s.whatsapp.net`;
    const timestamp = typeof body.timestamp === "number" && Number.isFinite(body.timestamp) ? body.timestamp : Date.now();

    if (sender !== expectedSender || groupJid !== configuredGroup) {
      return NextResponse.json({ error: "Pengirim atau grup tidak diizinkan." }, { status: 403 });
    }
    if (!rawText.trim() || rawText.length > 200_000) {
      return NextResponse.json({ error: "Teks pesan tidak valid." }, { status: 400 });
    }
    const now = Date.now();
    const parsed = parseAll(rawText, now);
    if (!parsed.length) {
      return NextResponse.json({ error: "Tidak ada tiket terdeteksi." }, { status: 400 });
    }

    const [areas, existing] = await Promise.all([listAreas(null), listIncidentsForServer(null)]);
    const allAreaIds = new Set(areas.map((a) => a.id));
    if (!allAreaIds.has(areaId)) {
      return NextResponse.json({ error: "Area tujuan tidak tersedia." }, { status: 400 });
    }

    const byTicket = new Map<string, Incident>();
    for (const it of existing) {
      const k = realTicket(it.ticket);
      if (k && k !== "-" && !byTicket.has(k)) byTicket.set(k, it);
    }
    for (const p of parsed) {
      const k = realTicket(p.ticket);
      if (!k || k === "-") continue;
      const stored = byTicket.get(k);
      if (stored && stored.areaId && stored.areaId !== areaId) {
        return NextResponse.json(
          { error: "Nomor tiket/INC sudah terdaftar di area lain.", code: "DUPLICATE_TICKET" },
          { status: 409 },
        );
      }
    }

    const result = mergeIngestServer(existing, parsed, now, timestamp);
    const merged = result.touched.map((i) => ({ ...i, areaId }));
    if (!merged.length) return NextResponse.json({ ok: true, added: 0, updated: 0 });

    const { conflicts } = await upsertIncidentsChecked(merged, SYSTEM_ACTOR, (previous, incoming) => {
      const targetArea = previous?.areaId || areaId;
      if (!targetArea || !allAreaIds.has(targetArea)) {
        return `Ticket ${incoming.ticket || incoming.id}: select area JAK1 for this ticket.`;
      }
      if (previous?.areaId && previous.areaId !== targetArea) return "Forbidden";
      incoming.areaId = targetArea;
      return null;
    });

    return NextResponse.json({ ok: true, added: result.added, updated: result.updated, conflicts });
  } catch (e) {
    return fail(e);
  }
}
