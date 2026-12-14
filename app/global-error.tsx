"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#16181b",
          color: "#e6e8ea",
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          padding: 20,
        }}
      >
        <div style={{ maxWidth: 360, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ margin: "0 0 16px", color: "rgba(255,255,255,0.6)", fontSize: 14 }}>
            The app failed to load. Reload the page or try again.
          </p>
          <button
            onClick={reset}
            style={{
              border: 0,
              borderRadius: 10,
              padding: "10px 16px",
              background: "#d5d8dc",
              color: "#16181b",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {error.digest && (
            <p style={{ marginTop: 12, fontSize: 12, color: "rgba(255,255,255,0.4)" }}>Reference: {error.digest}</p>
          )}
        </div>
      </body>
    </html>
  );
}
