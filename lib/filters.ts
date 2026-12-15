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
  { key: "all", label: "Semua", tone: "all" },
  { key: "active", label: "Aktif", tone: "active" },
  { key: "critical", label: "≤1 Jam", tone: "critical", alert: true },
  { key: "overdue", label: "Lewat waktu", tone: "overdue", alert: true },
  { key: "late", label: "SLA terlewat", tone: "late", alert: true },
  { key: "paused", label: "Ditahan", tone: "paused" },
  { key: "resolved", label: "Selesai", tone: "resolved" },
  { key: "archived", label: "Arsip", tone: "archived" },
];

export const FILTER_KEYS: Filter[] = FILTER_SPECS.map((f) => f.key);

export function filterLabel(key: Filter): string {
  return FILTER_SPECS.find((f) => f.key === key)?.label ?? key;
}
