import type { Area } from "./types";

export function isAllAreaPlaceholder(a: Pick<Area, "id" | "code" | "name"> | { id?: string; code?: string; name?: string } | null | undefined): boolean {
  const id = String(a?.id ?? "").trim().toLowerCase();
  const code = String(a?.code ?? "").trim().toLowerCase();
  const name = String(a?.name ?? "").trim().toLowerCase();
  return id === "all" || code === "all" || code === "all area" || name === "all area" || name === "all" || name === "semua area";
}

/**
 * Kode area untuk tampilan: id dipetakan ke kode, duplikat (termasuk beda huruf besar/kecil
 * atau baris area ganda) dibuang supaya label tidak tampil dobel (mis. "JKT, JKT").
 */
export function areaCodes(areaIds: string[], areas: Area[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of areaIds) {
    if ((id || "").trim().toLowerCase() === "all") continue;
    const area = areas.find((a) => a.id === id);
    if (isAllAreaPlaceholder(area ?? { id })) continue;
    const code = (area?.code ?? id).trim();
    const key = code.toLowerCase();
    if (!code || key === "all" || key === "all area" || seen.has(key)) continue;
    seen.add(key);
    out.push(code.toUpperCase());
  }
  return out;
}

/** Label cakupan area akun, mis. "JKT" / "Jakarta Raya" atau "Semua area". */
export function areaLabel(areaIds: string[], areas: Area[], empty = "Semua area"): string {
  const codes = areaCodes(areaIds, areas);
  return codes.length ? codes.join(", ") : empty;
}
