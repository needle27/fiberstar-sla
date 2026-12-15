import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listAreas, listIncidents, listTeams, upsertIncidents } from "@/lib/store";
import type { Incident, SessionUser, Team } from "@/lib/types";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });
const fail = (e: unknown) => NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function isValidIncident(i: unknown): i is Incident {
  if (!i || typeof i !== "object") return false;
  const o = i as Record<string, unknown>;
  return typeof o.id === "string" && !!o.id && typeof o.ticket === "string" && typeof o.title === "string" &&
    isNum(o.openedAt) && isNum(o.slaHours) && o.slaHours > 0 && typeof o.isResolved === "boolean" &&
    Array.isArray(o.complaints) && Array.isArray(o.actionItems) && typeof o.tim === "string" && typeof o.pic === "string";
}

function teamArea(teamCode: string, teams: Team[]): string | undefined {
  const matches = teams.filter((t) => t.code.trim().toLowerCase() === teamCode.trim().toLowerCase());
  const ids = [...new Set(matches.map((t) => t.areaId || t.area?.trim().toLowerCase()).filter((x): x is string => !!x))];
  return ids.length === 1 ? ids[0] : undefined;
}

function canAccessArea(session: SessionUser, areaId: string | undefined, allAreaIds: string[]) {
  if (session.role === "SUPER_ADMIN") return true;
  return !!areaId && session.areaIds.includes(areaId);
}

export async function GET() {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const [incidents, teams, areas] = await Promise.all([listIncidents(), listTeams(), listAreas()]);
    const allAreaIds = areas.map((a) => a.id);
    const migratedTeams = teams.map((t) => ({
      ...t,
      areaId: t.areaId || areas.find((a) => a.code.toLowerCase() === (t.area || "").trim().toLowerCase())?.id,
    }));
    const scopedTeams = migratedTeams.filter((t) => canAccessArea(session, t.areaId, allAreaIds));
    const scopedIncidents = incidents
      .map((i) => ({ ...i, areaId: i.areaId || teamArea(i.tim, migratedTeams) }))
      .filter((i) => canAccessArea(session, i.areaId, allAreaIds));
    return NextResponse.json({ incidents: scopedIncidents, teams: scopedTeams });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const body = (await req.json()) as { incidents?: unknown; targetAreaId?: string };
    if (!Array.isArray(body.incidents) || body.incidents.length > 500) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const valid = body.incidents.filter(isValidIncident);
    if (!valid.length) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

    const [stored, teams, areas] = await Promise.all([listIncidents(), listTeams(), listAreas()]);
    const allAreaIds = new Set(areas.map((a) => a.id));
    const byId = new Map(stored.map((i) => [i.id, i]));
    const prepared: Incident[] = [];
    for (const incoming of valid) {
      const previous = byId.get(incoming.id);
      const existingArea = previous?.areaId || (previous ? teamArea(previous.tim, teams) : undefined);
      let areaId = existingArea;
      if (!previous) {
        areaId = session.role === "PIC_AREA" ? session.areaIds[0] : (incoming.areaId || body.targetAreaId);
      } else if (session.role === "SUPER_ADMIN" && incoming.areaId) {
        areaId = incoming.areaId;
      } else if (!areaId) {
        areaId = incoming.areaId || body.targetAreaId;
      }
      if (!areaId || !allAreaIds.has(areaId)) return NextResponse.json({ error: "Tentukan area JAK1/JAK2 untuk tiket ini." }, { status: 400 });
      if (!canAccessArea(session, areaId, [...allAreaIds])) return forbidden();
      const assignedTeamArea = teamArea(incoming.tim, teams);
      if (assignedTeamArea && assignedTeamArea !== areaId) {
        return NextResponse.json({ error: "Area tiket harus sesuai dengan area tim yang dipilih." }, { status: 400 });
      }
      // PIC Area cannot move records across areas, including by forging the request payload.
      if (session.role === "PIC_AREA" && previous && existingArea !== session.areaIds[0]) return forbidden();
      if (previous && existingArea && incoming.areaId && incoming.areaId !== existingArea && session.role !== "SUPER_ADMIN") return forbidden();
      prepared.push({ ...incoming, areaId });
    }

    const { conflicts } = await upsertIncidents(prepared, session);
    return NextResponse.json({ ok: true, conflicts });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const body = (await req.json()) as { ids?: unknown };
    if (!Array.isArray(body.ids)) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    const [incidents, teams] = await Promise.all([listIncidents(), listTeams()]);
    const byId = new Map(incidents.map((i) => [i.id, i]));
    const updates: Incident[] = [];
    for (const rawId of body.ids) {
      const id = String(rawId);
      const item = byId.get(id);
      if (!item) continue;
      const areaId = item.areaId || teamArea(item.tim, teams);
      if (!canAccessArea(session, areaId, [])) return forbidden();
      updates.push({ ...item, areaId, isArchived: true, archivedAt: Date.now(), version: (item.version ?? 0) + 1, updatedAt: Date.now() });
    }
    if (updates.length) await upsertIncidents(updates, session);
    // Deletion endpoint is an archive operation so the audit trail and KPI records remain available.
    return NextResponse.json({ ok: true, archived: updates.length });
  } catch (e) {
    return fail(e);
  }
}
