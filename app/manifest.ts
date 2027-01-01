import type { MetadataRoute } from "next";
import { ICON_VERSION } from "@/lib/version";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TRIDENT JKT · SLA Fiber",
    short_name: "TRIDENT JKT",
    description: "Do Better. Monitoring tiket gangguan, SLA, dan kesiapan tim lapangan Jakarta Raya.",
    start_url: "/",
    display: "standalone",
    background_color: "#121316",
    theme_color: "#121316",
    orientation: "portrait-primary",
    share_target: {
      action: "/",
      method: "GET",
      params: { text: "text", title: "title" },
    },
    icons: [
      { src: `/icon-192.png?v=${ICON_VERSION}`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/icon-512.png?v=${ICON_VERSION}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: `/icon-512.png?v=${ICON_VERSION}`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/icon.svg?v=${ICON_VERSION}`, sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
