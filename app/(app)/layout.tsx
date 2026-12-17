import { redirect } from "next/navigation";
import { isAuthed } from "@/lib/auth";
import { DashboardProvider } from "@/components/dashboard/DashboardContext";
import { AppShell } from "@/components/dashboard/AppShell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (!(await isAuthed())) redirect("/login");
  return (
    <DashboardProvider>
      <AppShell>{children}</AppShell>
    </DashboardProvider>
  );
}
