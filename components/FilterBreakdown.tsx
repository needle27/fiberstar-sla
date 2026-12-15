"use client";

import { FILTER_SPECS } from "@/lib/filters";
import type { Filter } from "@/lib/types";

/** Kartu filter 2 kolom: titik status, label, dan angka. Tanpa pill dan tanpa garis porsi. */
export function FilterBreakdown({
  counts,
  active,
  onSelect,
}: {
  counts: Record<Filter, number>;
  active: Filter;
  onSelect: (filter: Filter) => void;
}) {
  return (
    <section className="bd" aria-label="Ticket filters">
      {FILTER_SPECS.map((f) => {
        const count = counts[f.key];
        return (
          <button
            key={f.key}
            type="button"
            aria-pressed={active === f.key}
            className={`bd-item bd-${f.tone}${active === f.key ? " is-on" : ""}`}
            onClick={() => onSelect(f.key)}
          >
            <span className="bd-dot" aria-hidden="true" />
            <span className="bd-label">{f.label}</span>
            <span className={`bd-count${f.alert && count > 0 ? " is-alert" : ""}`}>{count}</span>
          </button>
        );
      })}
    </section>
  );
}
