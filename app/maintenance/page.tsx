import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "TRIDENT JKT · Maintenance",
  description: "Dashboard SLA sedang dalam pemeliharaan.",
};

export default function Maintenance() {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "#0e100e",
        color: "#f3f7f4",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
      }}
    >
      <section
        style={{
          width: "100%",
          maxWidth: 420,
          padding: "36px 28px",
          textAlign: "center",
          background: "#1a1d1a",
          border: "1px solid rgba(255,255,255,0.10)",
          borderRadius: 20,
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: 48,
            height: 48,
            margin: "0 auto 20px",
            display: "grid",
            placeItems: "center",
            borderRadius: 14,
            background: "#2b2f2b",
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="25"
            height="25"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v18" />
            <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
            <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
          </svg>
        </div>
        <h1 style={{ margin: 0, fontSize: 28, letterSpacing: "-0.02em" }}>
          TRIDENT JKT
        </h1>
        <p
          style={{
            margin: "8px 0 0",
            color: "#5fd395",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
          }}
        >
          West, north, center — do better
        </p>
        <h2 style={{ margin: "24px 0 8px", fontSize: 18 }}>Sedang dalam pemeliharaan</h2>
        <p style={{ margin: 0, color: "#a3aaa4", fontSize: 15, lineHeight: 1.55 }}>
          Dashboard SLA sementara tidak dapat diakses. <strong>Developer sedang handle FO cut.</strong> Silakan coba lagi beberapa saat lagi.
        </p>
      </section>
    </main>
  );
}
