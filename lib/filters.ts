import type { Filter } from "./types";

/** Satu sumber kebenaran untuk daftar filter: label, warna, dan penanda perhatian. */
export type FilterSpec = {
  key: Filter;
  label: string;
  /** Kelas warna titik: dipetakan ke token --tone-* di CSS. */
  tone: Filter;
  alert?: boolean;
};

export const FILTER_SPECS: FilterSpec[] = [
  { key: "all", label: "All", tone: "all" },
  { key: "active", label: "Active", tone: "active" },
  { key: "critical", label: "≤1 Hour", tone: "critical", alert: true },
  { key: "overdue", label: "Over SLA", tone: "overdue", alert: true },
  { key: "late", label: "Done Over SLA", tone: "late", alert: true },
  { key: "paused", label: "Hold", tone: "paused" },
  { key: "resolved", label: "Done", tone: "resolved" },
  { key: "archived", label: "Archived", tone: "archived" },
];

export const FILTER_KEYS: Filter[] = FILTER_SPECS.map((f) => f.key);

export function filterLabel(key: Filter): string {
  return FILTER_SPECS.find((f) => f.key === key)?.label ?? key;
}
