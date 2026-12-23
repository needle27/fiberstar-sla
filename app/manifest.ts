import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TRIDENT JKT · SLA Fiber",
    short_name: "TRIDENT JKT",
    description: "West, north, center — do better. Pantau SLA tiket fiber dan KPI tim lapangan.",
    start_url: "/",
    display: "standalone",
    background_color: "#f2f2f7",
    theme_color: "#f9f9fb",
    orientation: "portrait-primary",
    share_target: {
      action: "/",
      method: "GET",
      params: { text: "text", title: "title" },
    },
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
