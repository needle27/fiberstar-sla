import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TRIDENT JKT · Fiber SLA Command",
  description: "Fiber SLA Command · Jakarta Barat · Utara · Pusat — Pantau countdown SLA tiket & KPI 95% secara real-time.",
};
export const viewport: Viewport = { themeColor: "#0a0f1a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
