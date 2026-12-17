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
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F7F5" },
    { media: "(prefers-color-scheme: dark)", color: "#090A0C" },
  ],
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
      <html lang="id" suppressHydrationWarning>
      <body>
        <script
          // Terapkan tema sebelum render agar tidak berkedip terang saat mode gelap.
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('trident_theme_v1');var d=t==='dark'||((!t||t==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}",
          }}
        />
        {children}
      </body>
    </html>
  );
}
