"use client";

import { useEffect, useState } from "react";
import { useDashboard } from "./DashboardContext";
import { BrandMark } from "./ui";

/** Layar pembuka saat data pertama (tiket, tim, area) masih dimuat. */
export function BootLoader() {
  const d = useDashboard();
  const [phase, setPhase] = useState<"shown" | "leaving" | "hidden">(d.loaded ? "hidden" : "shown");

  useEffect(() => {
    if (!d.loaded) {
      setPhase("shown");
      return;
    }
    setPhase("leaving");
    const timer = window.setTimeout(() => setPhase("hidden"), 460);
    return () => window.clearTimeout(timer);
  }, [d.loaded]);

  if (phase === "hidden") return null;

  return (
    <div
      className={`boot-loader${phase === "leaving" ? " is-leaving" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Memuat data awal aplikasi"
    >
      <div className="boot-ambient" aria-hidden="true"><i /><i /><i /></div>

      <div className="boot-stage">
        <div className="boot-icon-glass">
          <span className="boot-icon-shine" aria-hidden="true" />
          <BrandMark />
        </div>

        <div className="boot-copy">
          <h1>TRIDENT <b>JKT</b></h1>
          <p>Jakarta Raya — Do Better</p>
        </div>
      </div>

      <div className="boot-status">
        <div className="boot-progress" aria-hidden="true"><span /></div>
        <div className="boot-status-line">
          <i className="boot-dot" aria-hidden="true" />
          <span>Memuat tiket dan tim lapangan</span>
        </div>
      </div>
    </div>
  );
}
