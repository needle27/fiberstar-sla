"use client";

import type { ReactNode } from "react";
import { ICON_VERSION } from "@/lib/version";
import { BS_ICONS } from "./bootstrapIcons";

export type IconName =
  | "ticket" | "team" | "users" | "settings" | "plus" | "search" | "more"
  | "close" | "check" | "chat" | "pause" | "play" | "archive" | "edit"
  | "trash" | "refresh" | "logout" | "chevron" | "bell" | "sun" | "moon"
  | "download" | "copy" | "link" | "clock" | "filter" | "grid" | "list"
  | "dashboard";

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      {BS_ICONS[name].map((p, i) => (
        <path key={i} d={p.d} fillRule={p.evenodd ? "evenodd" : undefined} />
      ))}
    </svg>
  );
}

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <img src={`/IMG_5545.jpeg?v=${ICON_VERSION}`} alt="" draggable={false} />
    </span>
  );
}

export function BrandLoader({ overlay = false, label = "Menyiapkan halaman…", sublabel }: { overlay?: boolean; label?: string; sublabel?: string }) {
  if (overlay) {
    return (
      <div className="brand-loader brand-loader-overlay" role="status" aria-live="polite" aria-label={sublabel ? `${label} ${sublabel}` : label}>
        <div className="brand-loader-head">
          <span className="brand-loader-brand">
            <BrandMark />
            <span>TRIDENT <b>JKT</b></span>
          </span>
          <div className="brand-loader-progress" aria-hidden="true"><i /></div>
        </div>
        <div className="brand-loader-center">
          <span className="brand-loader-mark"><BrandMark /></span>
          <div className="brand-loader-copy-group">
            <p className="brand-loader-copy">{label}</p>
            {sublabel && <p className="brand-loader-sub">{sublabel}</p>}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="brand-loader brand-loader-route" role="status" aria-live="polite" aria-label={label}>
      <div className="brand-loader-progress" aria-hidden="true"><i /></div>
      <div className="brand-loader-inline">
        <BrandMark />
        <span>{label}</span>
      </div>
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Memuat data…">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton-row" key={i}>
          <span className="sk sk-rail" />
          <span className="sk sk-line w40" />
          <span className="sk sk-line w70" />
          <span className="sk sk-line w25" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-title">{title}</div>
      {hint && <div className="empty-hint">{hint}</div>}
      {action}
    </div>
  );
}
