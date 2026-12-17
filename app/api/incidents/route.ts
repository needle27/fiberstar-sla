import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { deleteIncidents, listAreas, listIncidents, listIncidentsDigest, listIncidentsForServer, listTeams, upsertIncidentsChecked, ValidationError } from "@/lib/store";
import type { Incident, SessionUser, Team } from "@/lib/types";
import { canDeleteTickets } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
const forbidden = () => NextResponse.json({ error: "Forbidden" }, { status: 403 });
const fail = (e: unknown) => {
  const message = e instanceof Error ? e.message : "Server error";
  // Validation problems are client-correctable: 400, not 500. The sync hook treats
  // 4xx as permanent rejections instead of retrying forever via the offline queue.
  if (e instanceof ValidationError) {
    const status = message === "Forbidden" ? 403 : 400;
    return NextResponse.json({ error: status === 403 ? "Forbidden" : message }, { status });
  }
  const status = message === "Forbidden" ? 403 : 500;
  return NextResponse.json({ error: status === 403 ? "Forbidden" : message }, { status });
};
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function isValidIncident(i: unknown): i is Incident {
  if (!i || typeof i !== "object") return false;
  const o = i as Record<string, unknown>;
  return typeof o.id === "string" && !!o.id && typeof o.ticket === "string" && typeof o.title === "string" &&
    isNum(o.openedAt) && isNum(o.slaHours) && o.slaHours > 0 && typeof o.isResolved === "boolean" &&
    Array.isArray(o.complaints) && Array.isArray(o.actionItems) && typeof o.tim === "string" && typeof o.pic === "string";
}

function teamArea(teamCode: string, teams: Team[]): string | undefined {
  const code = teamCode.trim().toLowerCase();
  if (!code) return undefined;
  const matches = teams.filter((t) => t.code.trim().toLowerCase() === code);
  const ids = [...new Set(matches.map((t) => t.areaId || t.area?.trim().toLowerCase()).filter((x): x is string => !!x))];
  return ids.length === 1 ? ids[0] : undefined;
}

function canAccessArea(session: SessionUser, areaId: string | undefined) {
  if (session.role === "SUPER_ADMIN") return true;
  return !!areaId && session.areaIds.includes(areaId);
}

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const areaScope = session.role === "SUPER_ADMIN" ? null : session.areaIds;
    // Cheap digest first: avoid transferring full incident/team rows when nothing changed.
    const digest = await listIncidentsDigest(areaScope);
    const ifNoneMatch = req.headers.get("if-none-match");
    if (ifNoneMatch && ifNoneMatch === digest) {
      return new NextResponse(null, { status: 304, headers: { ETag: digest, "Cache-Control": "private, no-cache" } });
    }

    const [incidents, teams, areas] = await Promise.all([
      listIncidents(areaScope),
      listTeams(areaScope),
      listAreas(areaScope),
    ]);
    const migratedTeams = teams.map((t) => ({
      ...t,
      areaId: t.areaId || areas.find((a) => a.code.toLowerCase() === (t.area || "").trim().toLowerCase())?.id,
    }));
    const scopedIncidents = incidents
      .map((i) => ({ ...i, areaId: i.areaId || teamArea(i.tim, migratedTeams) }))
      .filter((i) => canAccessArea(session, i.areaId));
    // API contract: list response contains incidents + teams. rawText is stripped by store for bandwidth.
    return NextResponse.json({ incidents: scopedIncidents, teams: migratedTeams }, { headers: { ETag: digest, "Cache-Control": "private, no-cache" } });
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

    const [teams, areas] = await Promise.all([listTeams(null), listAreas(null)]);
    const allAreaIds = new Set(areas.map((a) => a.id));

    const normTicket = (v: unknown) => String(v ?? "").trim().toUpperCase();

    // Prepare request-side area assignment; authoritative stored-row checks happen in upsertIncidentsChecked.
    const prepared: Incident[] = [];
    for (const incoming of valid) {
      let areaId = incoming.areaId || body.targetAreaId;
      if (!areaId) {
        const inferred = teamArea(incoming.tim, teams);
        // Only infer from team code when mapping is unambiguous.
        if (inferred) areaId = inferred;
      }
      if (session.role === "PIC_AREA") areaId = session.areaIds[0] || areaId;
      // area may be resolved later against stored row in validator for updates; for creates require it.
      prepared.push({ ...incoming, ...(areaId ? { areaId } : {}) });
    }

    // Guard server-side: nomor tiket/INC harus unik global (mencegah duplikat lintas area / data legacy tanpa areaId).
    // PIC hanya melihat area sendiri, jadi cek dilakukan terhadap seluruh namespace.
    const allExisting = await listIncidentsForServer(null);
    const byTicket = new Map<string, Incident>();
    for (const it of allExisting) {
      const k = normTicket(it.ticket);
      if (k && k !== "-" && !byTicket.has(k)) byTicket.set(k, it);
    }
    for (const x of prepared) {
      const k = normTicket(x.ticket);
      const existing = byTicket.get(k);
      if (existing && existing.id !== x.id) {
        const existingArea = existing.areaId || teamArea(existing.tim, teams);
        const sameArea = !!(existingArea && x.areaId && existingArea === x.areaId);
        const knownToUser = !!(existingArea && canAccessArea(session, existingArea));
        if (sameArea || knownToUser) {
          return NextResponse.json({ error: "Conflict: nomor tiket sudah ada", conflicts: [existing] }, { status: 409 });
        }
        return NextResponse.json({ error: "Nomor tiket/INC sudah terdaftar (mungkin di area lain). Gunakan nomor yang berbeda atau minta admin cek.", code: "DUPLICATE_TICKET" }, { status: 409 });
      }
      if (k && k !== "-") byTicket.set(k, x);
    }

    const { conflicts } = await upsertIncidentsChecked(prepared, session, (previous, incoming) => {
      const existingArea = previous?.areaId || (previous ? teamArea(previous.tim, teams) : undefined);
      let areaId = existingArea;
      if (!previous) {
        areaId = session.role === "PIC_AREA" ? session.areaIds[0] : (incoming.areaId || body.targetAreaId || teamArea(incoming.tim, teams));
      } else if (session.role === "SUPER_ADMIN" && incoming.areaId) {
        areaId = incoming.areaId;
      } else if (!areaId) {
        areaId = incoming.areaId || body.targetAreaId || teamArea(incoming.tim, teams);
      }

      if (!areaId || !allAreaIds.has(areaId)) {
        return `Ticket ${incoming.ticket || incoming.id}: select area JAK1/JAK2 for this ticket.`;
      }
      if (!canAccessArea(session, areaId)) return "Forbidden";

      const assignedTeamArea = teamArea(incoming.tim, teams);
      if (assignedTeamArea && assignedTeamArea !== areaId) {
        return "Ticket area must match the selected team area.";
      }
      // PIC Area cannot move records across areas, including by forging the request payload.
      if (session.role === "PIC_AREA" && previous && existingArea && existingArea !== session.areaIds[0]) return "Forbidden";
      if (previous && existingArea && incoming.areaId && incoming.areaId !== existingArea && session.role !== "SUPER_ADMIN") return "Forbidden";

      // Normalize final area used for write.
      incoming.areaId = areaId;
      return null;
    });

    return NextResponse.json({ ok: true, conflicts });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return unauthorized();
  try {
    const body = (await req.json()) as { ids?: unknown; permanent?: unknown };
    if (!Array.isArray(body.ids)) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

    const [teams, areas] = await Promise.all([listTeams(null), listAreas(null)]);
    const allAreaIds = new Set(areas.map((a) => a.id));
    const ids = [...new Set(body.ids.map(String).filter(Boolean))];
    // Build archive updates; only for existing rows. Missing IDs are ignored to keep idempotent behavior.
    // We need stored rows for permission checks; fetch through store API by listing scoped is not enough.
    const incidents = await listIncidentsRawForDelete();
    const byId = new Map(incidents.map((i) => [i.id, i]));
    if (body.permanent === true) {
      if (!canDeleteTickets(session.role)) return forbidden();
      const deleting: string[] = [];
      for (const id of ids) {
        const item = byId.get(id);
        if (!item) continue;
        const areaId = item.areaId || teamArea(item.tim, teams);
        if (!areaId || !allAreaIds.has(areaId)) {
          if (session.role !== "SUPER_ADMIN") return forbidden();
        } else if (!canAccessArea(session, areaId)) {
          return forbidden();
        }
        deleting.push(id);
      }
      if (deleting.length) await deleteIncidents(deleting);
      return NextResponse.json({ ok: true, deleted: deleting.length });
    }
    const updates: Incident[] = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (!item) continue;
      const areaId = item.areaId || teamArea(item.tim, teams);
      if (!areaId || !allAreaIds.has(areaId)) {
        // legacy ambiguous row: do not archive via blind area expansion
        if (session.role !== "SUPER_ADMIN") return forbidden();
      }
      updates.push({ ...item, areaId: areaId || item.areaId, isArchived: true, archivedAt: Date.now(), version: (item.version ?? 0) + 1, updatedAt: Date.now() });
    }

    if (updates.length) {
      await upsertIncidentsChecked(updates, session, (previous, incoming) => {
        if (!previous) return "Ticket not found.";
        const areaId = previous.areaId || teamArea(previous.tim, teams) || incoming.areaId;
        if (!areaId || !canAccessArea(session, areaId)) return "Forbidden";
        // Force archive-only mutation target area to stored area.
        incoming.areaId = areaId;
        return null;
      });
    }
    // Deletion endpoint is an archive operation so the audit trail and KPI records remain available.
    return NextResponse.json({ ok: true, archived: updates.length });
  } catch (e) {
    return fail(e);
  }
}

// Internal helper via store module boundary.
async function listIncidentsRawForDelete(): Promise<Incident[]> {
  const mod = await import("@/lib/store");
  return mod.listIncidentsForServer();
}
