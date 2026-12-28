import { BrandMark } from "./ui";

/** Layar tunggu saat pindah halaman. Dipakai lewat app/(app)/loading.tsx, jadi hanya tampil kalau halaman benar-benar menunggu. */
export function RouteLoader() {
  return (
    <div className="route-loader" role="status" aria-live="polite" aria-label="Memuat halaman">
      <div className="boot-icon-glass">
        <span className="boot-icon-shine" aria-hidden="true" />
        <BrandMark />
      </div>
      <div className="boot-progress" aria-hidden="true"><span /></div>
      <div className="boot-status-line">
        <i className="boot-dot" aria-hidden="true" />
        <span>Memuat halaman</span>
      </div>
    </div>
  );
}
