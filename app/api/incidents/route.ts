import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { deleteIncidents, listIncidents, listTeams, upsertIncidents } from "@/lib/store";
import type { Incident } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const fail = (e: unknown) =>
  NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });

export async function GET() {
  if (!(await isAuthed())) return unauthorized();
  try {
    return NextResponse.json({ incidents: await listIncidents(), teams: await listTeams() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { incidents } = (await req.json()) as { incidents: Incident[] };
    if (!Array.isArray(incidents) || incidents.length > 500)
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    // Hanya simpan objek yang punya id: item rusak tidak boleh masuk Redis/berkas.
    const valid = incidents.filter(
      (i): i is Incident => !!i && typeof i === "object" && typeof i.id === "string" && i.id !== "",
    );
    if (!valid.length) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    await upsertIncidents(valid);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { ids } = (await req.json()) as { ids: string[] };
    if (Array.isArray(ids) && ids.length) await deleteIncidents(ids.map(String));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
