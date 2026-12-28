import { Suspense } from "react";
import { TicketsPage } from "@/components/dashboard/pages/TicketsPage";
import { Skeleton } from "@/components/dashboard/ui";

export default function Page() {
  return (
    <Suspense fallback={<div className="page"><Skeleton rows={5} /></div>}>
      <TicketsPage />
    </Suspense>
  );
}
