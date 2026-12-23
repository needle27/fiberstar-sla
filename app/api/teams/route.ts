import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { deleteTeams, listTeams, upsertTeams } from "@/lib/store";
import type { Team } from "@/lib/types";
import { canManageTeams } from "@/lib/permissions";

export const dynamic = "force-dynamic";
const unauthorized = () => NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
const forbidden = () => NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : "Terjadi kesalahan server." }, { status: 500 });

export async function GET() {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    // Tim bersifat global (tidak terkait area). Tiket tetap punya area.
    return NextResponse.json({ teams: await listTeams(null) });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageTeams(session.role)) return forbidden();
  try {
    const { teams: input } = (await req.json()) as { teams?: unknown };
    if (!Array.isArray(input) || input.length > 200) return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
    const existing = await listTeams(null);
    const valid: Team[] = [];
    for (const raw of input) {
      if (!raw || typeof raw !== "object") continue;
      const t = raw as Team;
      if (typeof t.id !== "string" || !t.id || typeof t.code !== "string" || !t.code.trim()) continue;
      valid.push({ ...t, areaId: undefined, area: "", code: t.code.trim(), name: (t.name ?? "").trim(), members: (t.members ?? "").trim() });
    }
    if (!valid.length) return NextResponse.json({ error: "Tidak ada data tim yang valid." }, { status: 400 });

    const replacing = new Set(valid.map((team) => team.id));
    const codeOwner = new Map<string, string>();
    for (const team of [...existing.filter((team) => !replacing.has(team.id)), ...valid]) {
      const code = team.code.trim().toLowerCase();
      if (!code) continue;
      const priorId = codeOwner.get(code);
      if (priorId && priorId !== team.id) return NextResponse.json({ error: `Kode tim ${team.code} sudah dipakai.` }, { status: 409 });
      codeOwner.set(code, team.id);
    }
    await upsertTeams(valid);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  if (!canManageTeams(session.role)) return forbidden();
  try {
    const body = (await req.json()) as { ids?: unknown };
    if (!Array.isArray(body.ids)) return NextResponse.json({ error: "Data tidak valid." }, { status: 400 });
    const teams = await listTeams(null);
    const ids = body.ids.map(String);
    const selected = teams.filter((t) => ids.includes(t.id));
    await deleteTeams(selected.map((t) => t.id));
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
