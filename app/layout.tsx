import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TRIDENT JKT · Fiber SLA Command",
  description:
    "West, north, center — do better. Fiber SLA command for JAK1, JAK2, and Pusat: ticket countdowns and the 95% KPI.",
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
  // Warna area status bar disetel mengikuti tema aplikasi (localStorage),
  // bukan prefers-color-sistem — lihat skrip boot dan DashboardContext.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
      <html lang="id" suppressHydrationWarning>
      <body>
        <script
          // Terapkan tema sebelum render agar tidak berkedip terang saat mode gelap,
          // lalu samakan meta theme-color (warna strip status bar) dengan tema aplikasi.
          // Default: dark (sesuai preferensi tampilan dashboard).
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('trident_theme_v1');var d=t==='light'?false:(t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches:true);document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.style.colorScheme=d?'dark':'light';var c=d?'#0F1014':'#FDFDFD';var m=document.querySelector('meta[name=\"theme-color\"]');if(!m){m=document.createElement('meta');m.setAttribute('name','theme-color');document.head.appendChild(m);}m.setAttribute('content',c);m.removeAttribute('media');}catch(e){}",
          }}
        />
        {children}
      </body>
    </html>
  );
}
