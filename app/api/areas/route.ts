import { NextResponse } from "next/server";
import { isAllAreaPlaceholder } from "@/lib/areas";
import { withSession } from "@/lib/api-helpers";
import { ensureBootstrapUsers, listAreas } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = withSession(async (session) => {
  await ensureBootstrapUsers();
  const areaScope = session.role === "SUPER_ADMIN" ? null : session.areaIds;
  const areas = await listAreas(areaScope);
  return NextResponse.json({ areas: areas.filter((area) => area.active && !isAllAreaPlaceholder(area)) });
});
