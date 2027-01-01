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

export interface IncidentActivity {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  summary: string;
  at: number;
}

/** Semua waktu disimpan sebagai epoch milidetik. */
export interface Incident {
  id: string;
  areaId?: string;
  createdById?: string;
  createdByName?: string;
  updatedById?: string;
  updatedByName?: string;
  activity?: IncidentActivity[];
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

export interface CompletionDetails {
  rfo: string;
  action: string;
  reason: string;
  totalHoldMinutes: number | null;
}

export type Filter = "all" | "active" | "critical" | "overdue" | "late" | "paused" | "resolved" | "archived";
export type Sort = "urgent" | "newest" | "ticket";
export type KpiPeriod = "today" | "w1" | "w2" | "w3" | "w4" | "w5" | "month" | "all";

/** Tim lapangan yang dikelola manual. `code` dipakai sebagai foreign key di tiket. */
export interface Team {
  id: string;
  /** Kode tim (mis. JK2-FO3); disimpan di Incident.tim. */
  code: string;
  /** Nama tim / manusia (mis. FAHIZAL). */
  name: string;
  members?: string;
  area?: string;
  areaId?: string;
  isActive?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type Role = "PIC_AREA" | "LEADER_AREA" | "SUPER_ADMIN";

export interface Area {
  id: string;
  code: string;
  name: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface User {
  id: string;
  username: string;
  name: string;
  role: Role;
  areaIds: string[];
  active: boolean;
  mustSetPassword?: boolean;
  sessionVersion?: number;
  passwordHash: string;
  lastSeenAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export type UserPublic = Omit<User, "passwordHash" | "sessionVersion"> & { lastSeenAt?: number | null };

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: Role;
  areaIds: string[];
  sessionVersion?: number;
  mustSetPassword?: boolean;
}
