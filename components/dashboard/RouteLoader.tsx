import { BrandLoader } from "./ui";

/** Layar tunggu saat pindah halaman. Dipakai lewat app/(app)/loading.tsx, jadi hanya tampil kalau halaman benar-benar menunggu. */
export function RouteLoader() {
  return <BrandLoader overlay label="Menyiapkan halaman…" sublabel="Mohon tunggu sebentar…" />;
}
