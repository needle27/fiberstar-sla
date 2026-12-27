/** Layar tunggu saat pindah halaman. Dipakai lewat app/(app)/loading.tsx, jadi hanya tampil kalau halaman benar-benar menunggu. */
export function RouteLoader() {
  return (
    <div className="route-loader" role="status" aria-live="polite" aria-label="Memuat halaman">
      <div className="boot-icon-glass">
        <span className="boot-icon-shine" aria-hidden="true" />
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v18" />
            <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
            <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
          </svg>
        </span>
      </div>
      <div className="boot-progress" aria-hidden="true"><span /></div>
      <div className="boot-status-line">
        <i className="boot-dot" aria-hidden="true" />
        <span>Memuat halaman</span>
      </div>
    </div>
  );
}
