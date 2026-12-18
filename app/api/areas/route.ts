import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ensureBootstrapUsers, listAreas } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureBootstrapUsers();
  const areaScope = session.role === "SUPER_ADMIN" ? null : session.areaIds;
  const areas = await listAreas(areaScope);
  return NextResponse.json({ areas: areas.filter((area) => area.active && area.id !== "all" && area.code.toUpperCase() !== "ALL") });
}
