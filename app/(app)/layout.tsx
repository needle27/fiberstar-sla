import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { listAreas } from "@/lib/store";
import { isAllAreaPlaceholder } from "@/lib/areas";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";
import { AppShell } from "@/components/dashboard/AppShell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  // Cakupan area identik dengan GET /api/areas: SUPER_ADMIN semua area, lainnya hanya area sesi.
  const areas = await listAreas(session.role === "SUPER_ADMIN" ? null : session.areaIds);
  const initialAreas = areas.filter((area) => area.active && !isAllAreaPlaceholder(area));
  return (
    <DashboardProvider initialMe={session} initialAreas={initialAreas}>
      <AppShell>{children}</AppShell>
    </DashboardProvider>
  );
}
