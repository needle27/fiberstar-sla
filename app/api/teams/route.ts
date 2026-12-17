import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { deleteTeams, listAreas, listTeams, upsertTeams } from "@/lib/store";
import type { Team } from "@/lib/types";

export const dynamic = "force-dynamic";
const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });
const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
const canAccess = (role: string, areaId: string | undefined, areaIds: string[]) => role === "SUPER_ADMIN" || (!!areaId && areaIds.includes(areaId));

export async function GET() {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const areaScope = session.role === "SUPER_ADMIN" ? null : session.areaIds;
    const [teams, areas] = await Promise.all([listTeams(areaScope), listAreas(session.role === "SUPER_ADMIN" ? null : session.areaIds)]);
    const mapped = teams.map((t) => ({
      ...t,
      areaId: t.areaId || areas.find((a) => a.code.toLowerCase() === (t.area || "").trim().toLowerCase())?.id,
    }));
    return NextResponse.json({ teams: mapped.filter((t) => canAccess(session.role, t.areaId, session.areaIds)) });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const { teams: input } = (await req.json()) as { teams?: unknown };
    if (!Array.isArray(input) || input.length > 200) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const [existing, areas] = await Promise.all([listTeams(null), listAreas(null)]);
    const existingById = new Map(existing.map((t) => [t.id, t]));
    const areaIds = new Set(areas.map((a) => a.id));
    const valid: Team[] = [];
    for (const raw of input) {
      if (!raw || typeof raw !== "object") continue;
      const t = raw as Team;
      if (typeof t.id !== "string" || !t.id || typeof t.code !== "string" || !t.code.trim()) continue;
      const previous = existingById.get(t.id);
      let areaId = previous?.areaId;
      if (!previous) areaId = session.role === "PIC_AREA" ? session.areaIds[0] : t.areaId;
      if (!areaId) areaId = areas.find((a) => a.code.toLowerCase() === (t.area || "").trim().toLowerCase())?.id;
      if (!areaId || !areaIds.has(areaId) || !canAccess(session.role, areaId, session.areaIds)) return forbidden();
      if (previous && previous.areaId && previous.areaId !== areaId) return forbidden();
      valid.push({ ...t, areaId, area: areas.find((a) => a.id === areaId)?.code ?? "", code: t.code.trim(), name: (t.name ?? "").trim() });
    }
    if (!valid.length) return NextResponse.json({ error: "No valid team data or area not specified." }, { status: 400 });
    const replacing = new Set(valid.map((team) => team.id));
    // Kode tim unik per area. Kode yang sama boleh ada di area berbeda (mis. tim vendor yang bisa handle semua area),
    // tapi tidak boleh duplikat dalam area yang sama.
    const codeAreaOwner = new Map<string, string>(); // key: code::areaId -> team.id
    for (const team of [...existing.filter((team) => !replacing.has(team.id)), ...valid]) {
      const code = team.code.trim().toLowerCase();
      const areaId = team.areaId || areas.find((area) => area.code.toLowerCase() === (team.area || "").trim().toLowerCase())?.id;
      if (!code || !areaId) continue;
      const key = `${code}::${areaId}`;
      const priorId = codeAreaOwner.get(key);
      if (priorId && priorId !== team.id) {
        return NextResponse.json({ error: `Kode tim ${team.code} sudah dipakai di area yang sama.` }, { status: 409 });
      }
      codeAreaOwner.set(key, team.id);
    }
    await upsertTeams(valid);
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const body = (await req.json()) as { ids?: unknown };
    if (!Array.isArray(body.ids)) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const [teams, areas] = await Promise.all([listTeams(null), listAreas(null)]);
    const ids = body.ids.map(String);
    const selected = teams.filter((t) => ids.includes(t.id));
    for (const t of selected) {
      const areaId = t.areaId || areas.find((a) => a.code.toLowerCase() === (t.area || "").trim().toLowerCase())?.id;
      if (!canAccess(session.role, areaId, session.areaIds)) return forbidden();
    }
    await deleteTeams(selected.map((t) => t.id));
    return NextResponse.json({ ok: true });
  } catch (e) { return fail(e); }
}
