import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TRIDENT JKT · Fiber SLA Command",
  description:
    "West, north, center — do better. Fiber SLA command for Jakarta Barat, Utara, and Pusat: ticket countdowns and the 95% KPI.",
  applicationName: "TRIDENT JKT",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "TRIDENT JKT",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};
export const viewport: Viewport = { themeColor: "#0f8a4d", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
