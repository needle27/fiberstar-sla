"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type { Area, CompletionDetails, Filter, Incident, KpiPeriod, SessionUser, Sort, Team, UserPublic } from "@/lib/types";
import { isAllAreaPlaceholder } from "@/lib/areas";
import { canDeleteTickets, canManageIncidents, canManageTeams, canManageUsers } from "@/lib/permissions";
import { parseAll } from "@/lib/parser";
import { SAMPLE_TEXT } from "@/lib/samples";
import { activeTeams, buildTeamMap, normalizeTeam, teamsFromTickets } from "@/lib/teams";
import {
  buildFollowUpWA,
  buildKpiRecapWA,
  buildTeamAppreciationWA,
  counts,
  filterByPeriod,
  incidentsToCsv,
  kpiAll,
  kpiByTeam,
  kpiPeriodLabel,
  mergeIngest,
  visible,
} from "@/lib/sla";
import type { TeamKpi } from "@/lib/sla";
import { currentAlertLevel, msUntilNextAlert, notifyBrowser, playAlertTone } from "./alerts";
import type { AlertLevel } from "./alerts";
import { useDashboardSync } from "./useDashboardSync";
import {
  ALERT_KEY,
  THEME_KEY,
  VIEW_KEY,
  writeIncidentCache,
  writeQueue,
  writeTeamCache,
} from "./storage";
import type { ThemeMode, ViewMode } from "./types";

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

function isStandalone() {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}
export type Toast = { msg: string; err: boolean; action?: { label: string; run: () => void } };

export async function copyText(str: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(str);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = str;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export type OverlayContextValue = {
  toast: Toast | null;
  say: (msg: string, err?: boolean) => void;
  dismissToast: () => void;
  addOpen: boolean;
  setAddOpen: (open: boolean) => void;
  detailId: string | null;
  setDetailId: (id: string | null) => void;
  holdTarget: Incident | null;
  setHoldTarget: (i: Incident | null) => void;
  doneTarget: Incident | null;
  setDoneTarget: (i: Incident | null) => void;
  editTarget: Incident | null;
  setEditTarget: (i: Incident | null) => void;
  archiveTarget: Incident | null;
  setArchiveTarget: (i: Incident | null) => void;
  permanentDeleteTarget: Incident | null;
  setPermanentDeleteTarget: (i: Incident | null) => void;
  passwordOpen: boolean;
  setPasswordOpen: (open: boolean) => void;
  signOutOpen: boolean;
  setSignOutOpen: (open: boolean) => void;
  installHelpOpen: boolean;
  setInstallHelpOpen: (open: boolean) => void;
};

export type OverlayActionsValue = Pick<
  OverlayContextValue,
  | "say"
  | "dismissToast"
  | "setAddOpen"
  | "setDetailId"
  | "setHoldTarget"
  | "setDoneTarget"
  | "setEditTarget"
  | "setArchiveTarget"
  | "setPermanentDeleteTarget"
  | "setPasswordOpen"
  | "setSignOutOpen"
  | "setInstallHelpOpen"
>;

type DashboardContextValue = {
  // session & reference data
  me: SessionUser | null;
  areas: Area[];
  selectedAreaId: string;
  setSelectedAreaId: (id: string) => void;
  users: UserPublic[];
  setUsers: React.Dispatch<React.SetStateAction<UserPublic[]>>;
  role: string | null;
  canTicket: boolean;
  canTeam: boolean;
  canUsers: boolean;

  // synced data
  items: Incident[];
  teams: Team[];
  teamMap: ReadonlyMap<string, Team>;
  itemsRef: React.MutableRefObject<Incident[]>;
  loaded: boolean;
  online: boolean;
  pendingCount: number;
  syncing: boolean;
  pull: () => Promise<boolean>;
  flushQueue: (quiet?: boolean) => Promise<boolean>;
  discardQueue: () => void;
  call: (method: "POST" | "DELETE", body: unknown) => Promise<void>;

  // view state
  now: number;
  filter: Filter;
  setFilter: (f: Filter) => void;
  period: KpiPeriod;
  setPeriod: (p: KpiPeriod) => void;
  sort: Sort;
  setSort: (s: Sort) => void;
  query: string;
  setQuery: (q: string) => void;
  dateFrom: string;
  setDateFrom: (d: string) => void;
  dateTo: string;
  setDateTo: (d: string) => void;
  viewMode: ViewMode;
  switchView: (mode: ViewMode) => void;
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  alertsOn: boolean;
  toggleAlerts: () => Promise<void>;
  installPrompt: InstallPromptEvent | null;
  installed: boolean;
  triggerInstall: () => Promise<void>;

  // derived
  periodItems: Incident[];
  periodLabel: string;
  kAll: ReturnType<typeof kpiAll>;
  kTeams: TeamKpi[];
  c: Record<Filter, number>;
  list: Incident[];
  resolvedActiveIds: string[];

  // actions
  ingest: (raw: string, areaId?: string) => boolean;
  loadSample: () => void;
  mutate: (id: string, fn: (i: Incident, ts: number) => Incident) => void;
  mutateMany: (ids: string[], fn: (i: Incident, ts: number) => Incident, msg: string) => void;
  startHold: (id: string, reason: string) => void;
  resumeHold: (id: string) => void;
  toggleResolve: (id: string) => void;
  completeTicket: (id: string, details: CompletionDetails) => void;
  toggleArchive: (id: string) => void;
  saveEdit: (updated: Incident) => void;
  remove: (ids: string[], msg: string) => void;
  deleteTickets: (ids: string[]) => void;
  copyFollowUp: (i: Incident) => Promise<void>;
  logout: () => Promise<void>;
  saveTeam: (team: Team, msg: string) => void;
  removeTeam: (id: string) => void;
  deactivateTeams: (ids: string[]) => void;
  copyKpiWA: () => Promise<void>;
  copyTeamWA: (t: TeamKpi) => Promise<void>;
  exportCsv: () => void;
  unauth: () => void;
};

const DashboardContext = createContext<DashboardContextValue | null>(null);
const OverlayContext = createContext<OverlayContextValue | null>(null);
const OverlayActionsContext = createContext<OverlayActionsValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const value = useContext(DashboardContext);
  if (!value) throw new Error("useDashboard must be used inside DashboardProvider");
  return value;
}

export function useOverlay(): OverlayContextValue {
  const value = useContext(OverlayContext);
  if (!value) throw new Error("useOverlay must be used inside DashboardProvider");
  return value;
}

/** Hanya mengembalikan setter & `say`/`dismissToast` (referensi stabil — tidak memicu re-render saat toast/modal berubah). */
export function useOverlayActions(): OverlayActionsValue {
  const value = useContext(OverlayActionsContext);
  if (!value) throw new Error("useOverlayActions must be used inside DashboardProvider");
  return value;
}

function pickInitialAreaId(user: SessionUser | null | undefined, availableAreas: Area[]): string {
  return (
    user?.areaIds?.find((id) => id !== "all" && availableAreas.some((a) => a.id === id))
    || user?.areaIds?.find((id) => id !== "all")
    || availableAreas[0]?.id
    || ""
  );
}

export function DashboardProvider({
  children,
  initialMe,
  initialAreas,
}: {
  children: React.ReactNode;
  initialMe?: SessionUser | null;
  initialAreas?: Area[];
}) {
  const router = useRouter();
  const [areas, setAreas] = useState<Area[]>(() => (initialAreas ?? []).filter((a) => !isAllAreaPlaceholder(a)));
  const [selectedAreaId, setSelectedAreaId] = useState(() =>
    pickInitialAreaId(initialMe, (initialAreas ?? []).filter((a) => !isAllAreaPlaceholder(a))),
  );
  const [me, setMe] = useState<SessionUser | null>(initialMe ?? null);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>("all");
  const [period, setPeriod] = useState<KpiPeriod>("today");
  const [sort, setSort] = useState<Sort>("urgent");
  const [viewMode, setViewMode] = useState<ViewMode>("compact");
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "dark";
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "dark";
  });
  const [alertsOn, setAlertsOn] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [holdTarget, setHoldTarget] = useState<Incident | null>(null);
  const [doneTarget, setDoneTarget] = useState<Incident | null>(null);
  const [editTarget, setEditTarget] = useState<Incident | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Incident | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<Incident | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);

  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const alertedRef = useRef<Map<string, Set<AlertLevel>>>(new Map());
  const baselineSeeded = useRef(false);

  const say = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), err ? 8000 : 4000);
  }, []);
  const sayAction = useCallback((msg: string, action: NonNullable<Toast["action"]>) => {
    setToast({ msg, err: false, action });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 8000);
  }, []);
  const dismissToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);
  const unauth = useCallback(() => router.replace("/login"), [router]);

  const role = me?.role ?? null;
  const canTicket = role ? canManageIncidents(role) : false;
  const canTeam = role ? canManageTeams(role) : false;
  const canUsers = role ? canManageUsers(role) : false;

  const adoptTeams = useCallback((list: Incident[], current: Team[]) => {
    const merged = teamsFromTickets(list, current);
    if (merged.length === current.length) return merged;
    const added = merged.slice(current.length);
    void fetch("/api/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teams: added }),
    })
      .then(async (response) => {
        if (response.status === 401) return unauth();
        if (!response.ok) throw new Error("Gagal menyimpan tim.");
      })
      .catch(() => {
        // Pull berikutnya akan mencoba kembali.
      });
    return merged;
  }, [unauth]);

  const {
    items, setItems, teams, setTeams, itemsRef, online, loaded,
    pendingCount, syncing, pull, flushQueue, call,
  } = useDashboardSync({ userId: me?.id ?? null, say, unauth, adoptTeams });

  const discardQueue = useCallback(() => {
    writeQueue([]);
    say("Antrean perubahan offline dihapus.", true);
  }, [say]);

  useEffect(() => {
    try {
      const view = localStorage.getItem(VIEW_KEY);
      if (view === "compact" || view === "card") setViewMode(view);
      if (localStorage.getItem(ALERT_KEY) === "1") setAlertsOn(true);
    } catch {
      // Preferensi lokal tidak wajib.
    }
    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    const media = window.matchMedia("(display-mode: standalone)");
    const syncInstalled = () => setInstalled(isStandalone());
    syncInstalled();
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    media.addEventListener("change", syncInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener("change", syncInstalled);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      // Ikutkan strip status bar (meta theme-color) dengan tema aplikasi.
      // Warnanya = --glass terkomposit di atas --canvas, agar menyatu dengan header.
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", dark ? "#121316" : "#F7F7F9");
    };
    apply();
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* abaikan */ }
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  const hasServerBootstrap = initialMe != null && initialAreas !== undefined;
  useEffect(() => {
    if (hasServerBootstrap) return;
    void (async () => {
      try {
        const response = await fetch("/api/me", { cache: "no-store" });
        if (response.status === 401) return unauth();
        const payload = await response.json();
        if (!response.ok || !payload.user) return;
        const user = payload.user as SessionUser;
        setMe(user);
        const areaResponse = await fetch("/api/areas", { cache: "no-store" });
        const areaPayload = await areaResponse.json().catch(() => ({}));
        const availableAreas = (Array.isArray(areaPayload.areas) ? areaPayload.areas as Area[] : [])
          .filter((a) => !isAllAreaPlaceholder(a));
        setAreas(availableAreas);
        setSelectedAreaId(
          user.areaIds?.find((id) => id !== "all" && availableAreas.some((a) => a.id === id))
          || user.areaIds?.find((id) => id !== "all")
          || availableAreas[0]?.id
          || "",
        );
      } catch {
        // Sesi/data area akan dicoba ulang pada pemuatan berikutnya.
      }
    })();
  }, [hasServerBootstrap, unauth]);

  const presenceUserId = me?.id ?? "";
  useEffect(() => {
    if (!presenceUserId) return;
    const heartbeat = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/presence", { method: "POST", keepalive: true })
        .then((res) => { if (res.status === 401) unauth(); })
        .catch(() => {});
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 30_000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [presenceUserId, unauth]);

  useEffect(() => {
    if (!presenceUserId) return;
    let lastTouch = 0;
    let inFlight = false;
    const touch = () => {
      const now = Date.now();
      if (inFlight || now - lastTouch < 60_000) return;
      lastTouch = now;
      inFlight = true;
      void fetch("/api/session/touch", { method: "POST", keepalive: true })
        .then((res) => { if (res.status === 401) unauth(); })
        .catch(() => {})
        .finally(() => { inFlight = false; });
    };
    const onActivity = () => touch();
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    window.addEventListener("touchstart", onActivity, { passive: true });
    window.addEventListener("scroll", onActivity, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("touchstart", onActivity);
      window.removeEventListener("scroll", onActivity);
    };
  }, [presenceUserId, unauth]);

  useEffect(() => {
    if (!canUsers) return;
    void (async () => {
      try {
        const r = await fetch("/api/users", { cache: "no-store" });
        if (!r.ok) return;
        const j = await r.json();
        if (Array.isArray(j.users)) setUsers(j.users as UserPublic[]);
      } catch {
        // abaikan
      }
    })();
  }, [canUsers]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!alertsOn || !loaded) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Mengembalikan true bila sebuah alert dipicu (satu alert per pemeriksaan, seperti sebelumnya).
    const check = (): boolean => {
      const current = itemsRef.current;
      const stamp = Date.now();
      const map = alertedRef.current;
      if (!baselineSeeded.current) {
        for (const i of current) {
          const lvl = currentAlertLevel(i, stamp);
          if (lvl) {
            const s = map.get(i.id) ?? new Set<AlertLevel>();
            s.add(lvl);
            if (lvl === "over") { s.add("30m"); s.add("60m"); }
            else if (lvl === "30m") s.add("60m");
            map.set(i.id, s);
          }
        }
        baselineSeeded.current = true;
        return false;
      }
      for (const i of current) {
        const lvl = currentAlertLevel(i, stamp);
        const seen = map.get(i.id);
        if (!lvl) {
          if (seen) map.delete(i.id);
          continue;
        }
        const levels = seen ?? new Set<AlertLevel>();
        if (levels.has(lvl)) continue;
        levels.add(lvl);
        if (lvl === "over") { levels.add("30m"); levels.add("60m"); }
        else if (lvl === "30m") levels.add("60m");
        map.set(i.id, levels);
        const label =
          lvl === "over" ? `OVER SLA: ${i.ticket}`
            : lvl === "30m" ? `≤30 menit tersisa: ${i.ticket}`
              : `≤1 jam tersisa: ${i.ticket}`;
        const detail = `${i.title} (${i.tim !== "-" ? i.tim : i.location})`;
        playAlertTone(lvl);
        notifyBrowser(`TRIDENT JKT · ${label}`, detail);
        say(`${label}: ${i.title}`, lvl === "over");
        return true;
      }
      return false;
    };
    const run = () => {
      const alerted = check();
      // Bila masih ada alert tertunda, periksa lagi 1 dtk kemudian; selain itu tidur sampai ambang berikutnya.
      timer = setTimeout(run, alerted ? 1000 : msUntilNextAlert(itemsRef.current, Date.now()));
    };
    run();
    return () => clearTimeout(timer);
    // `items` hanya sebagai pemicu penjadwalan ulang; data dibaca dari itemsRef.
  }, [alertsOn, loaded, items, say, itemsRef]);

  const switchView = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    try { localStorage.setItem(VIEW_KEY, mode); } catch { /* abaikan */ }
  }, []);

  const toggleAlerts = useCallback(async () => {
    const next = !alertsOn;
    setAlertsOn(next);
    baselineSeeded.current = false;
    try { localStorage.setItem(ALERT_KEY, next ? "1" : "0"); } catch { /* abaikan */ }
    if (next) {
      playAlertTone("confirm");
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        await Notification.requestPermission().catch(() => {});
      }
      say("Alert SLA aktif (≤1 jam, ≤30 menit, atau over SLA).");
    } else {
      say("Alert SLA nonaktif.");
    }
  }, [alertsOn, say]);

  const triggerInstall = useCallback(async () => {
    if (installed) return say("Aplikasi sudah terpasang di perangkat ini.");
    if (!installPrompt) {
      setInstallHelpOpen(true);
      return;
    }
    await installPrompt.prompt();
    const res = await installPrompt.userChoice.catch(() => ({ outcome: "dismissed" }));
    if (res.outcome === "accepted") {
      setInstallPrompt(null);
      setInstalled(true);
    }
  }, [installPrompt, installed, say]);

  const ingest = useCallback((raw: string, areaOverride?: string): boolean => {
    const ts = Date.now();
    const area = areaOverride || selectedAreaId;
    if (!area) {
      say("Pilih area tiket terlebih dahulu.", true);
      return false;
    }
    const parsed = parseAll(raw, ts).map((item) => ({ ...item, areaId: area }));
    if (!parsed.length) {
      say("Teks tiket tidak dapat dibaca. Periksa format tiket.", true);
      return false;
    }
    const { list: merged, touched, added, updated } = mergeIngest(itemsRef.current, parsed, ts);
    itemsRef.current = merged;
    setItems(merged);
    writeIncidentCache(merged);
    setFilter((prev) => (prev === "resolved" || prev === "paused" || prev === "archived" ? "all" : prev));
    call("POST", { incidents: touched });
    const resolvedCount = touched.filter((t) => t.isResolved).length;
    if (added && updated) say(`+${added} tiket baru, ${updated} diperbarui.`);
    else if (added === 1 && resolvedCount === 1) say(`Tiket done ${touched[0].ticket} ditambahkan. Periksa waktu done sebelum diarsipkan.`);
    else if (added === 1) say(`Countdown dimulai: ${touched[0].ticket}`);
    else if (added && resolvedCount === added) say(`+${added} tiket done ditambahkan. Periksa waktu done sebelum diarsipkan.`);
    else if (added) say(`+${added} tiket ditambahkan dan countdown dimulai.`);
    else say(`${updated} tiket diperbarui.`);
    return true;
  }, [call, itemsRef, say, selectedAreaId, setItems]);

  const loadSample = useCallback(() => ingest(SAMPLE_TEXT), [ingest]);

  const mutate = useCallback((id: string, fn: (i: Incident, ts: number) => Incident) => {
    if (!canTicket) { say("Akun ini tidak memiliki izin untuk mengubah tiket.", true); return; }
    const ts = Date.now();
    const cur = itemsRef.current.find((i) => i.id === id);
    if (!cur) return;
    const next = { ...fn({ ...cur }, ts), version: (cur.version ?? 0) + 1, updatedAt: ts };
    const out = itemsRef.current.map((i) => (i.id === id ? next : i));
    itemsRef.current = out;
    setItems(out);
    writeIncidentCache(out);
    call("POST", { incidents: [next] });
  }, [call, canTicket, itemsRef, say, setItems]);

  const mutateMany = useCallback((ids: string[], fn: (i: Incident, ts: number) => Incident, msg: string) => {
    if (!canTicket) { say("Akun ini tidak memiliki izin untuk mengubah tiket.", true); return; }
    if (!ids.length) return;
    const ts = Date.now();
    const idSet = new Set(ids);
    const touched: Incident[] = [];
    const nextList = itemsRef.current.map((cur) => {
      if (!idSet.has(cur.id)) return cur;
      const next = { ...fn({ ...cur }, ts), version: (cur.version ?? 0) + 1, updatedAt: ts };
      touched.push(next);
      return next;
    });
    if (!touched.length) return;
    itemsRef.current = nextList;
    setItems(nextList);
    writeIncidentCache(nextList);
    call("POST", { incidents: touched });
    say(msg);
  }, [call, canTicket, itemsRef, say, setItems]);

  const startHold = useCallback((id: string, reason: string) => {
    const clean = reason.trim();
    mutate(id, (i, ts) => {
      if (i.isResolved || i.isPaused) return i;
      const hist = [...(i.holdHistory ?? [])];
      hist.push({ startedAt: ts, endedAt: null, reason: clean || "Tanpa catatan" });
      i.pauseStartedAt = ts;
      i.isPaused = true;
      i.holdReason = clean;
      i.holdHistory = hist;
      return i;
    });
    setHoldTarget(null);
    say(clean ? `Tiket masuk hold: ${clean}` : "Tiket masuk hold.");
  }, [mutate, say]);

  const resumeHold = useCallback((id: string) => {
    mutate(id, (i, ts) => {
      if (!i.isPaused) return i;
      i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
      i.pauseStartedAt = null;
      i.isPaused = false;
      i.holdReason = "";
      if (i.holdHistory?.length) {
        const hist = i.holdHistory.map((h) => ({ ...h }));
        const last = hist[hist.length - 1];
        if (last && last.endedAt == null) last.endedAt = ts;
        i.holdHistory = hist;
      }
      return i;
    });
    say("Countdown dilanjutkan.");
  }, [mutate, say]);

  const toggleResolve = useCallback((id: string) => {
    const before = itemsRef.current.find((x) => x.id === id);
    const closing = !!before && !before.isResolved;
    mutate(id, (i, ts) => {
      if (i.isResolved) {
        i.isResolved = false;
        i.resolvedAt = null;
        i.restoredAt = null;
        i.isArchived = false;
        i.archivedAt = null;
        if (i.status === "DONE" || i.status === "CLOSED") i.status = "DOWN";
      } else {
        if (i.isPaused) {
          i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
          i.pauseStartedAt = null;
          i.isPaused = false;
          i.holdReason = "";
          if (i.holdHistory?.length) {
            const hist = i.holdHistory.map((h) => ({ ...h }));
            const last = hist[hist.length - 1];
            if (last && last.endedAt == null) last.endedAt = ts;
            i.holdHistory = hist;
          }
        }
        i.isResolved = true;
        i.resolvedAt = ts;
        i.status = "CLOSED";
      }
      return i;
    });
    if (closing && before) {
      const snapshot = { ...before };
      sayAction("Tiket ditandai Done.", {
        label: "Urungkan",
        run: () => {
          mutate(id, () => ({ ...snapshot }));
          say("Tiket dikembalikan ke Running.");
        },
      });
    }
  }, [mutate, itemsRef, sayAction, say]);

  const completeTicket = useCallback((id: string, details: CompletionDetails) => {
    mutate(id, (i, ts) => {
      if (i.isResolved) return i;
      if (i.isPaused) {
        i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
        i.pauseStartedAt = null;
        i.isPaused = false;
        i.holdReason = "";
        if (i.holdHistory?.length) {
          const hist = i.holdHistory.map((h) => ({ ...h }));
          const last = hist[hist.length - 1];
          if (last && last.endedAt == null) last.endedAt = ts;
          i.holdHistory = hist;
        }
      }
      if (details.totalHoldMinutes != null) i.pausedSeconds = Math.max(0, Math.round(details.totalHoldMinutes * 60));
      i.isResolved = true;
      i.resolvedAt = ts;
      i.status = "CLOSED";
      const holdMinutes = Math.max(0, Math.round(i.pausedSeconds / 60));
      const completion = [
        `RFO: ${details.rfo}`,
        `ACTION: ${details.action}`,
        ...(holdMinutes > 0 ? [`Total Hold: ${holdMinutes} menit`] : []),
        `Alasan: ${details.reason}`,
      ].join("\n");
      i.notes = i.notes?.trim() ? `${i.notes.trim()}\n\n${completion}` : completion;
      return i;
    });
    setDoneTarget(null);
    say("Tiket ditandai Done dengan laporan lengkap.");
  }, [mutate, say]);

  const toggleArchive = useCallback((id: string) => {
    const cur = itemsRef.current.find((x) => x.id === id);
    if (!cur) return;
    const archiving = !cur.isArchived;
    mutate(id, (i, ts) => {
      i.isArchived = archiving;
      i.archivedAt = archiving ? ts : null;
      return i;
    });
    say(archiving ? "Tiket diarsipkan dan tetap dihitung dalam KPI." : "Tiket dikembalikan dari arsip.");
  }, [itemsRef, mutate, say]);

  const saveEdit = useCallback((updated: Incident) => {
    if (!canTicket) { say("Akun ini tidak memiliki izin untuk mengubah tiket.", true); return; }
    const ts = Date.now();
    const next: Incident = { ...updated, version: (updated.version ?? 0) + 1, updatedAt: ts };
    const out = itemsRef.current.map((i) => (i.id === next.id ? next : i));
    itemsRef.current = out;
    setItems(out);
    writeIncidentCache(out);
    call("POST", { incidents: [next] });
    setEditTarget(null);
    say(`Perubahan tiket ${next.ticket} disimpan.`);
  }, [call, canTicket, itemsRef, say, setItems]);

  const remove = useCallback((ids: string[], msg: string) => {
    if (!canTicket) { say("Akun ini tidak memiliki izin untuk mengubah tiket.", true); return; }
    if (!ids.length) return;
    const out = itemsRef.current.filter((i) => !ids.includes(i.id));
    itemsRef.current = out;
    setItems(out);
    writeIncidentCache(out);
    call("DELETE", { ids });
    say(msg);
  }, [call, canTicket, itemsRef, say, setItems]);

  const deleteTickets = useCallback((ids: string[]) => {
    if (!me || !canDeleteTickets(me.role)) {
      say("Akun ini tidak memiliki izin untuk menghapus tiket.", true);
      return;
    }
    if (!ids.length) return;
    const out = itemsRef.current.filter((i) => !ids.includes(i.id));
    itemsRef.current = out;
    setItems(out);
    writeIncidentCache(out);
    void call("DELETE", { ids, permanent: true });
  }, [call, itemsRef, me, say, setItems]);

  const copyFollowUp = useCallback(async (i: Incident) => {
    const ok = await copyText(buildFollowUpWA(i, Date.now(), teams));
    say(ok ? `Pesan follow-up untuk ${i.ticket} disalin.` : "Gagal menyalin pesan.", !ok);
  }, [say, teams]);

  const logout = useCallback(async () => {
    await fetch("/api/login", { method: "DELETE" });
    router.replace("/login");
  }, [router]);

  const saveTeam = useCallback((next: Team, msg: string) => {
    if (!canTeam) { say("Akun ini tidak memiliki izin untuk mengelola tim.", true); return; }
    const item = normalizeTeam({
      ...next,
      areaId: next.areaId || selectedAreaId,
      area: areas.find((area) => area.id === (next.areaId || selectedAreaId))?.code || "",
    });
    const prev = teams;
    const before = prev.find((t) => t.id === item.id);
    const exists = !!before;
    const list = exists ? prev.map((t) => (t.id === item.id ? item : t)) : [...prev, item];
    setTeams(list);
    writeTeamCache(list);
    if (before && before.code !== item.code) {
      const from = before.code.trim().toLowerCase();
      const to = item.code.trim();
      const ids = itemsRef.current.filter((i) => String(i.tim ?? "").split(/[,;/|\n]+/).some((p) => p.trim().toLowerCase() === from)).map((i) => i.id);
      if (ids.length) mutateMany(ids, (i) => {
        const parts = String(i.tim ?? "").split(/[,;/|\n]+/).map((p) => p.trim()).filter(Boolean);
        const seen = new Set<string>();
        const out: string[] = [];
        for (const p of parts) {
          const next = p.trim().toLowerCase() === from ? to : p;
          const k = next.trim().toLowerCase();
          if (!next.trim() || seen.has(k)) continue;
          seen.add(k); out.push(next.trim());
        }
        return { ...i, tim: out.length ? out.join(", ") : "-" };
      }, `${ids.length} tiket dipindahkan ke ${item.code}.`);
    }
    void fetch("/api/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teams: [item] }),
    })
      .then(async (r) => {
        if (r.status === 401) return unauth();
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error ?? "Gagal menyimpan tim.");
        }
        say(msg);
      })
      .catch((e) => {
        setTeams(prev);
        writeTeamCache(prev);
        say(e instanceof Error ? e.message : "Gagal menyimpan tim. Coba lagi saat online.", true);
      });
  }, [areas, canTeam, itemsRef, mutateMany, say, selectedAreaId, setTeams, teams, unauth]);

  const removeTeam = useCallback((id: string) => {
    if (!canTeam) { say("Akun ini tidak memiliki izin untuk mengelola tim.", true); return; }
    const cur = teams.find((t) => t.id === id);
    if (!cur) return;
    const prev = teams;
    const list = prev.filter((t) => t.id !== id);
    setTeams(list);
    writeTeamCache(list);
    void fetch("/api/teams", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [id] }),
    })
      .then(async (r) => {
        if (r.status === 401) return unauth();
        if (!r.ok) throw new Error("Gagal menonaktifkan tim.");
        say(`Tim ${cur.name || cur.code} dinonaktifkan.`);
      })
      .catch(() => {
        setTeams(prev);
        writeTeamCache(prev);
        say("Gagal menonaktifkan tim. Coba lagi saat online.", true);
      });
  }, [canTeam, say, setTeams, teams, unauth]);

  const deactivateTeams = useCallback((ids: string[]) => {
    if (!canTeam) { say("Akun ini tidak memiliki izin untuk mengelola tim.", true); return; }
    if (!ids.length) return;
    const idSet = new Set(ids);
    const prev = teams;
    const stamp = Date.now();
    const changed = prev.filter((t) => idSet.has(t.id)).map((t) => ({ ...t, isActive: false, updatedAt: stamp }));
    if (!changed.length) return;
    const next = prev.map((t) => (idSet.has(t.id) ? changed.find((c) => c.id === t.id)! : t));
    setTeams(next);
    writeTeamCache(next);
    void fetch("/api/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teams: changed }),
    })
      .then(async (r) => {
        if (r.status === 401) return unauth();
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error ?? "Gagal menonaktifkan tim.");
        }
        say(`${changed.length} tim dinonaktifkan.`);
      })
      .catch((e) => {
        setTeams(prev);
        writeTeamCache(prev);
        say(e instanceof Error ? e.message : "Gagal menonaktifkan tim. Coba lagi saat online.", true);
      });
  }, [canTeam, say, setTeams, teams, unauth]);

  const teamMap = useMemo(() => buildTeamMap(teams), [teams]);
  const periodItems = useMemo(() => filterByPeriod(items, period, now), [items, period, now]);
  const periodLabel = kpiPeriodLabel(period, now);
  const kAll = useMemo(() => kpiAll(periodItems, now), [periodItems, now]);
  const kTeams = useMemo(() => kpiByTeam(periodItems, now, activeTeams(teams)), [periodItems, now, teams]);
  const c = useMemo(() => counts(items, now), [items, now]);
  const list = useMemo(() => visible(items, filter, sort, query, now), [items, filter, sort, query, now]);
  const resolvedActiveIds = useMemo(
    () => items.filter((i) => i.isResolved && !i.isArchived).map((i) => i.id),
    [items],
  );

  const copyKpiWA = useCallback(async () => {
    const ok = await copyText(buildKpiRecapWA(kAll, kTeams, periodLabel, Date.now()));
    say(ok ? `Rekap KPI (${periodLabel}) disalin.` : "Gagal menyalin rekap.", !ok);
  }, [kAll, kTeams, periodLabel, say]);

  const copyTeamWA = useCallback(async (t: TeamKpi) => {
    const ok = await copyText(buildTeamAppreciationWA(t, periodLabel, Date.now()));
    say(ok ? `Pesan apresiasi untuk ${t.team} disalin.` : "Gagal menyalin pesan.", !ok);
  }, [periodLabel, say]);

  const exportCsv = useCallback(() => {
    if (!periodItems.length) return say("Tidak ada tiket pada periode ini untuk diekspor.", true);
    const csv = incidentsToCsv(periodItems, Date.now());
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `trident-jkt-sla-${period}-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    say(`Ekspor CSV selesai (${periodItems.length} tiket).`);
  }, [period, periodItems, say]);

  const overlayActions = useMemo<OverlayActionsValue>(() => ({
    say, dismissToast,
    setAddOpen, setDetailId,
    setHoldTarget, setDoneTarget, setEditTarget,
    setArchiveTarget, setPermanentDeleteTarget,
    setPasswordOpen, setSignOutOpen, setInstallHelpOpen,
  }), [say, dismissToast]);

  const overlay = useMemo<OverlayContextValue>(() => ({
    toast, say, dismissToast,
    addOpen, setAddOpen, detailId, setDetailId,
    holdTarget, setHoldTarget, doneTarget, setDoneTarget, editTarget, setEditTarget,
    archiveTarget, setArchiveTarget, permanentDeleteTarget, setPermanentDeleteTarget,
    passwordOpen, setPasswordOpen, signOutOpen, setSignOutOpen,
    installHelpOpen, setInstallHelpOpen,
  }), [
    toast, say, dismissToast, addOpen, detailId, holdTarget, doneTarget, editTarget,
    archiveTarget, permanentDeleteTarget, passwordOpen, signOutOpen, installHelpOpen,
  ]);

  const value = useMemo<DashboardContextValue>(() => ({
    me, areas, selectedAreaId, setSelectedAreaId, users, setUsers,
    role, canTicket, canTeam, canUsers,
    items, teams, teamMap, itemsRef, loaded, online, pendingCount, syncing,
    pull, flushQueue, discardQueue, call,
    now, filter, setFilter, period, setPeriod, sort, setSort, query, setQuery,
    dateFrom, setDateFrom, dateTo, setDateTo,
    viewMode, switchView, theme, setTheme, alertsOn, toggleAlerts,
    installPrompt, installed, triggerInstall,
    periodItems, periodLabel, kAll, kTeams, c, list, resolvedActiveIds,
    ingest, loadSample, mutate, mutateMany, startHold, resumeHold, toggleResolve, completeTicket,
    toggleArchive, saveEdit, remove, deleteTickets, copyFollowUp, logout, saveTeam, removeTeam,
    deactivateTeams, copyKpiWA, copyTeamWA, exportCsv, unauth,
  }), [
    me, areas, selectedAreaId, users, role, canTicket, canTeam, canUsers,
    items, teams, teamMap, itemsRef, loaded, online, pendingCount, syncing,
    pull, flushQueue, discardQueue, call,
    now, filter, period, sort, query, dateFrom, dateTo, viewMode, switchView, theme, alertsOn, toggleAlerts,
    installPrompt, installed, triggerInstall,
    periodItems, periodLabel, kAll, kTeams, c, list, resolvedActiveIds,
    ingest, loadSample, mutate, mutateMany, startHold, resumeHold, toggleResolve, completeTicket,
    toggleArchive, saveEdit, remove, deleteTickets, copyFollowUp, logout, saveTeam, removeTeam,
    deactivateTeams, copyKpiWA, copyTeamWA, exportCsv, unauth,
  ]);

  return (
    <OverlayActionsContext.Provider value={overlayActions}>
      <OverlayContext.Provider value={overlay}>
        <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>
      </OverlayContext.Provider>
    </OverlayActionsContext.Provider>
  );
}
