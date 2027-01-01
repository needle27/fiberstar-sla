"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="id">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#F7F7F9",
          color: "#121316",
          fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          padding: 20,
        }}
      >
        <div style={{ maxWidth: 360, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>Terjadi kesalahan</h1>
          <p style={{ margin: "0 0 16px", color: "#5B5E66", fontSize: 14 }}>
            Aplikasi gagal dimuat. Muat ulang halaman atau coba lagi.
          </p>
          <button
            onClick={reset}
            style={{
              border: 0,
              borderRadius: 10,
              padding: "10px 16px",
              background: "#F2541B",
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Coba lagi
          </button>
          {error.digest && (
            <p style={{ marginTop: 12, fontSize: 12, color: "#747780" }}>Kode referensi: {error.digest}</p>
          )}
        </div>
      </body>
    </html>
  );
}
