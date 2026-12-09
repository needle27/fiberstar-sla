import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { db } from "@/lib/supabase";
import type { Incident } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const fail = (e: unknown) =>
  NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });

export async function GET() {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { data, error } = await db().from("incidents").select("data").limit(2000);
    if (error) throw error;
    return NextResponse.json({ incidents: (data ?? []).map((r) => r.data as Incident) });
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
    const rows = incidents.map((i) => ({
      id: String(i.id),
      data: i,
      updated_at: new Date(i.updatedAt || Date.now()).toISOString(),
    }));
    if (rows.length) {
      const { error } = await db().from("incidents").upsert(rows);
      if (error) throw error;
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { ids } = (await req.json()) as { ids: string[] };
    if (!Array.isArray(ids) || !ids.length) return NextResponse.json({ ok: true });
    const { error } = await db().from("incidents").delete().in("id", ids.map(String));
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
