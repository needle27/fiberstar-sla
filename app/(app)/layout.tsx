import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";
import { AppShell } from "@/components/dashboard/AppShell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <DashboardProvider initialMe={session}>
      <AppShell>{children}</AppShell>
    </DashboardProvider>
  );
}
