import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TRIDENT JKT · Fiber SLA Command",
    short_name: "TRIDENT JKT",
    description: "Fiber SLA Command · Jakarta Barat · Utara · Pusat — Track 95% SLA and field team KPI.",
    start_url: "/",
    display: "standalone",
    background_color: "#16181b",
    theme_color: "#16181b",
    orientation: "portrait-primary",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
