import { redirect } from "next/navigation";
import { isAuthed } from "@/lib/auth";
import Dashboard from "@/components/dashboard/Dashboard";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!(await isAuthed())) redirect("/login");
  return <Dashboard />;
}
