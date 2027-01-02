"use client";

import { useEffect, useState } from "react";
import { useDashboard } from "./DashboardContext";
import { BrandLoader } from "./ui";

/** Layar pembuka saat data pertama (tiket, tim, area) masih dimuat. */
export function BootLoader() {
  const d = useDashboard();
  const [phase, setPhase] = useState<"shown" | "leaving" | "hidden">(() => (d.loaded ? "hidden" : "shown"));

  useEffect(() => {
    if (phase === "shown") {
      if (d.loaded) {
        setPhase("leaving");
        return;
      }
      // Fallback aman: jangan biarkan overlay menutup aplikasi selamanya.
      const fallback = window.setTimeout(() => setPhase("leaving"), 12000);
      return () => window.clearTimeout(fallback);
    }
    if (phase === "leaving") {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const timer = window.setTimeout(() => setPhase("hidden"), reduced ? 0 : 320);
      return () => window.clearTimeout(timer);
    }
  }, [d.loaded, phase]);

  if (phase === "hidden") return null;

  return (
    <div className={`boot-overlay${phase === "leaving" ? " is-leaving" : ""}`}>
      <BrandLoader overlay label="Menyiapkan dashboard" sublabel="Mohon tunggu sebentar…" />
    </div>
  );
}
