import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { ICON_VERSION } from "@/lib/version";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono", display: "swap" });

export const metadata: Metadata = {
  title: "TRIDENT JKT · SLA Fiber",
  description:
    "Field Operation Jakarta Raya — Beat the clock. Own the SLA.",
  applicationName: "TRIDENT JKT",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "TRIDENT JKT",
  },
  icons: {
    icon: [
      { url: `/icon.svg?v=${ICON_VERSION}`, type: "image/svg+xml" },
      { url: `/icon-192.png?v=${ICON_VERSION}`, sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: `/apple-touch-icon.png?v=${ICON_VERSION}`, sizes: "180x180", type: "image/png" }],
  },
};
export const viewport: Viewport = {
  // Warna area status bar disetel mengikuti tema aplikasi (localStorage),
  // bukan prefers-color-scheme. Lihat skrip boot dan DashboardContext.
  viewportFit: "cover",
  colorScheme: "light dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <body>
        <script
          // Terapkan tema sebelum render agar tidak berkedip terang saat mode gelap,
          // lalu samakan meta theme-color (warna strip status bar) dengan tema aplikasi.
          // Default: dark (sesuai preferensi tampilan dashboard).
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('trident_theme_v1');var d=t==='light'?false:(t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches:true);document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.style.colorScheme=d?'dark':'light';var s=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;if(s)document.documentElement.classList.add('pwa-standalone');var c=d?'#121316':'#F7F7F9';var m=document.querySelector('meta[name=\"theme-color\"]');if(!m){m=document.createElement('meta');m.setAttribute('name','theme-color');document.head.appendChild(m);}m.setAttribute('content',c);m.removeAttribute('media');}catch(e){}",
          }}
        />
        <SmoothScroll />
        {children}
      </body>
    </html>
  );
}
