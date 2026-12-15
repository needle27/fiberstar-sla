import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { deleteIncidents, listIncidents, listTeams, upsertIncidents } from "@/lib/store";
import { canManageIncidents } from "@/lib/users";
import type { Incident } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });
const fail = (e: unknown) =>
  NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Validasi bentuk minimum satu tiket sebelum disimpan.
 * Data lama yang dikirim ulang klien tetap lolos selama field wajibnya ada.
 */
function isValidIncident(i: unknown): i is Incident {
  if (!i || typeof i !== "object") return false;
  const o = i as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    o.id !== "" &&
    typeof o.ticket === "string" &&
    typeof o.title === "string" &&
    isNum(o.openedAt) &&
    isNum(o.slaHours) &&
    o.slaHours > 0 &&
    typeof o.isResolved === "boolean" &&
    Array.isArray(o.complaints) &&
    Array.isArray(o.actionItems) &&
    typeof o.tim === "string" &&
    typeof o.pic === "string"
  );
}

export async function GET() {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    return NextResponse.json({ incidents: await listIncidents(), teams: await listTeams() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageIncidents(session.role)) return forbidden();
  try {
    const { incidents } = (await req.json()) as { incidents: Incident[] };
    if (!Array.isArray(incidents) || incidents.length > 500)
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    // Hanya simpan tiket berbentuk benar: item rusak tidak boleh masuk Redis/berkas.
    const valid = incidents.filter(isValidIncident);
    if (!valid.length) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const { conflicts } = await upsertIncidents(valid);
    // conflicts berisi versi server yang lebih baru; klien memakainya untuk menolak tulisan yang sudah usang.
    return NextResponse.json({ ok: true, conflicts });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageIncidents(session.role)) return forbidden();
  try {
    const { ids } = (await req.json()) as { ids: string[] };
    if (Array.isArray(ids) && ids.length) await deleteIncidents(ids.map(String));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
