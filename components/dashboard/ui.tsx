"use client";

import type { ReactNode } from "react";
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
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v18" />
        <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
        <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
      </svg>
    </span>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Memuat data">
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
