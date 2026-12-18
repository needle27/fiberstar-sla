import type { Area } from "./types";

/**
 * Kode area untuk tampilan: id dipetakan ke kode, duplikat (termasuk beda huruf besar/kecil
 * atau baris area ganda) dibuang supaya label tidak tampil dobel seperti "JAK1, JAK1".
 */
export function areaCodes(areaIds: string[], areas: Area[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of areaIds) {
    if ((id || "").toLowerCase() === "all") continue;
    const code = (areas.find((a) => a.id === id)?.code ?? id).trim();
    const key = code.toLowerCase();
    if (!code || key === "all" || seen.has(key)) continue;
    seen.add(key);
    out.push(code.toUpperCase());
  }
  return out;
}

/** Label cakupan area akun, mis. "JAK1, JAK2" atau "Semua area". */
export function areaLabel(areaIds: string[], areas: Area[], empty = "Semua area"): string {
  const codes = areaCodes(areaIds, areas);
  return codes.length ? codes.join(", ") : empty;
}
