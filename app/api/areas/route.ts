import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ensureBootstrapUsers, listAreas } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureBootstrapUsers();
  const areas = await listAreas();
  const visible = session.role === "SUPER_ADMIN"
    ? areas
    : areas.filter((area) => session.areaIds.includes(area.id));
  return NextResponse.json({ areas: visible.filter((area) => area.active) });
}
