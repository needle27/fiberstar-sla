import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { deleteIncidents, listIncidents, upsertIncidents } from "@/lib/store";
import type { Incident } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const fail = (e: unknown) =>
  NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });

export async function GET() {
  if (!(await isAuthed())) return unauthorized();
  try {
    return NextResponse.json({ incidents: await listIncidents() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { incidents } = (await req.json()) as { incidents: Incident[] };
    if (!Array.isArray(incidents) || incidents.length > 500)
      return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
    await upsertIncidents(incidents);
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
