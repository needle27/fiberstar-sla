import { NextResponse } from "next/server";
import { badRequest, forbidden, serverError, withSession } from "@/lib/api-helpers";
import { canManageTeams } from "@/lib/permissions";
import { deleteTeams, listTeams, upsertTeams } from "@/lib/store";
import type { Team } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = withSession(async () => {
  try {
    // Tim bersifat global (tidak terkait area). Tiket tetap punya area.
    return NextResponse.json({ teams: await listTeams(null) });
  } catch (e) { return serverError(e); }
});

export const POST = withSession(async (session, req) => {
  if (!canManageTeams(session.role)) return forbidden();
  try {
    const { teams: input } = (await req.json()) as { teams?: unknown };
    if (!Array.isArray(input) || input.length > 200) return badRequest("Data tidak valid.");
    const existing = await listTeams(null);
    const valid: Team[] = [];
    for (const raw of input) {
      if (!raw || typeof raw !== "object") continue;
      const t = raw as Team;
      if (typeof t.id !== "string" || !t.id || typeof t.code !== "string" || !t.code.trim()) continue;
      valid.push({ ...t, areaId: undefined, area: "", code: t.code.trim(), name: (t.name ?? "").trim(), members: (t.members ?? "").trim() });
    }
    if (!valid.length) return badRequest("Tidak ada data tim yang valid.");

    const replacing = new Set(valid.map((team) => team.id));
    const codeOwner = new Map<string, string>();
    for (const team of [...existing.filter((team) => !replacing.has(team.id)), ...valid]) {
      const code = team.code.trim().toLowerCase();
      if (!code) continue;
      const priorId = codeOwner.get(code);
      if (priorId && priorId !== team.id) return badRequest(`Kode tim ${team.code} sudah dipakai.`, 409);
      codeOwner.set(code, team.id);
    }
    await upsertTeams(valid);
    return NextResponse.json({ ok: true });
  } catch (e) { return serverError(e); }
});

export const DELETE = withSession(async (session, req) => {
  if (!canManageTeams(session.role)) return forbidden();
  try {
    const body = (await req.json()) as { ids?: unknown };
    if (!Array.isArray(body.ids)) return badRequest("Data tidak valid.");
    const teams = await listTeams(null);
    const ids = new Set(body.ids.map(String));
    const selected = teams.filter((t) => ids.has(t.id));
    await deleteTeams(selected.map((t) => t.id));
    return NextResponse.json({ ok: true });
  } catch (e) { return serverError(e); }
});
