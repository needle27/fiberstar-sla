import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { ensureBootstrapUsers, listAreas } from "@/lib/store";

export const dynamic = "force-dynamic";

const isAllAreaPlaceholder = (area: { id?: string; code?: string; name?: string }) => {
  const id = String(area.id ?? "").trim().toLowerCase();
  const code = String(area.code ?? "").trim().toLowerCase();
  const name = String(area.name ?? "").trim().toLowerCase();
  return id === "all" || code === "all" || code === "all area" || name === "all area" || name === "all" || name === "semua area";
};

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sesi berakhir. Silakan masuk kembali." }, { status: 401 });
  await ensureBootstrapUsers();
  const areaScope = session.role === "SUPER_ADMIN" ? null : session.areaIds;
  const areas = await listAreas(areaScope);
  return NextResponse.json({ areas: areas.filter((area) => area.active && !isAllAreaPlaceholder(area)) });
}
