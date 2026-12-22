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

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-list" aria-busy="true" aria-label="Loading data">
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
