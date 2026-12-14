import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { deleteTeams, listTeams, upsertTeams } from "@/lib/store";
import type { Team } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const fail = (e: unknown) =>
  NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });

export async function GET() {
  if (!(await isAuthed())) return unauthorized();
  try {
    return NextResponse.json({ teams: await listTeams() });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { teams } = (await req.json()) as { teams: Team[] };
    if (!Array.isArray(teams) || teams.length > 200)
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    // Tim tanpa id atau nama tidak disimpan.
    const valid = teams.filter(
      (t): t is Team =>
        !!t &&
        typeof t === "object" &&
        typeof t.id === "string" &&
        t.id !== "" &&
        typeof t.name === "string" &&
        t.name.trim() !== "",
    );
    if (!valid.length) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    await upsertTeams(valid.map((t) => ({ ...t, name: t.name.trim() })));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  if (!(await isAuthed())) return unauthorized();
  try {
    const { ids } = (await req.json()) as { ids: string[] };
    if (Array.isArray(ids) && ids.length) await deleteTeams(ids.map(String));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
