export type IncidentKind = "FISHBONE" | "TSHOOT" | "INCIDENT" | "TIKET";
export type OpenTimeSource =
  | "Open Date/Time"
  | "Log Awal"
  | "ID Tiket"
  | "Waktu Paste"
  | "Manual";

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
  isResolved: boolean;
  resolvedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type Filter = "all" | "active" | "critical" | "overdue" | "paused" | "resolved";
export type Sort = "urgent" | "newest" | "ticket";
