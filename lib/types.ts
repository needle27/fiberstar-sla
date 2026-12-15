export type IncidentKind = "FISHBONE" | "TSHOOT" | "INCIDENT" | "TIKET";
export type OpenTimeSource =
  | "Open Date/Time"
  | "Log Awal"
  | "ID Tiket"
  | "Waktu Paste"
  | "TT Release"
  | "Manual";

export interface HoldEntry {
  startedAt: number;
  endedAt: number | null;
  reason: string;
}

/** Semua waktu disimpan sebagai epoch milidetik. */
export interface Incident {
  id: string;
  kind: IncidentKind;
  title: string;
  ticket: string;
  secondaryTicket: string;
  crt: string;
  location: string;
  address: string;
  device: string;
  portPon: string;
  impact: number;
  pic: string;
  tim: string;
  contact: string;
  openedAt: number;
  openTimeSource: OpenTimeSource;
  slaHours: number;
  status: string;
  complaints: string[];
  actionItems: string[];
  rawText: string;
  isPaused: boolean;
  pausedSeconds: number;
  pauseStartedAt: number | null;
  holdReason?: string;
  holdHistory?: HoldEntry[];
  isResolved: boolean;
  resolvedAt: number | null;
  isArchived?: boolean;
  archivedAt?: number | null;
  /** Waktu link up (SLA berhenti, tiket menunggu RFO/close). */
  restoredAt?: number | null;
  notes?: string;
  version?: number;
  createdAt: number;
  updatedAt: number;
}

export type Filter = "all" | "active" | "critical" | "overdue" | "late" | "paused" | "resolved" | "archived";
export type Sort = "urgent" | "newest" | "ticket";
export type KpiPeriod = "today" | "7d" | "month" | "all";

/** Tim lapangan yang dikelola manual. `code` dipakai sebagai foreign key di tiket. */
export interface Team {
  id: string;
  /** Kode tim (mis. JK2-FO3); disimpan di Incident.tim. */
  code: string;
  /** Nama tim / manusia (mis. FAHIZAL). */
  name: string;
  members?: string;
  area?: string;
  isActive?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type Role = "PIC_AREA" | "LEADER_AREA" | "SUPER_ADMIN";

export interface User {
  id: string;
  username: string;
  name: string;
  role: Role;
  area?: string;
  active: boolean;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
}

export type UserPublic = Omit<User, "passwordHash">;

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  area?: string;
}
