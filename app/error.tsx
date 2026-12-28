"use client";

import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="status-page">
      <div className="status-card panel">
        <h1>Terjadi kesalahan</h1>
        <p>Halaman tidak dapat dimuat. Coba lagi, lalu muat ulang jika masalah berlanjut.</p>
        <button className="btn primary" onClick={reset}>
          Coba lagi
        </button>
      </div>
    </main>
  );
}
