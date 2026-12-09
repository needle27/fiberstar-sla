import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FiberStar SLA",
  description: "Pantau countdown SLA tiket gangguan secara real-time.",
};
export const viewport: Viewport = { themeColor: "#f5f4ef" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
