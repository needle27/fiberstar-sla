"use client";

import { FilterBreakdown } from "@/components/FilterBreakdown";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { Area, Filter, Incident, KpiPeriod, Role, SessionUser, Sort, Team, UserPublic } from "@/lib/types";
import { canManageIncidents, canManageTeams, canManageUsers, roleLabel } from "@/lib/permissions";
import { parseAll } from "@/lib/parser";
import { SAMPLE_TEXT } from "@/lib/samples";
import { activeTeams, newTeamId, normalizeTeam, teamLabel, teamsFromTickets } from "@/lib/teams";
import {
  KPI_PERIODS,
  SLA_TARGET,
  badge,
  buildFollowUpWA,
  buildKpiRecapWA,
  buildTeamAppreciationWA,
  counts,
  countdown,
  elapsedLabel,
  filterByPeriod,
  fmtWIB,
  formatDurationShort,
  fromWibInputValue,
  incidentsToCsv,
  isLate,
  kpiAll,
  kpiByTeam,
  mergeIngest,
  neededForSlaTarget,
  normalizeIncident,
  progress,
  signedRemaining,
  toMapsLink,
  toWaLink,
  toWibInputValue,
  tone,
  totalPausedSec,
  visible,
} from "@/lib/sla";
import type { Kpi, TeamKpi } from "@/lib/sla";

const CACHE_KEY = "fiberstar_sla_cache_v1";
const TEAM_CACHE_KEY = "fiberstar_teams_cache_v1";
const QUEUE_KEY = "trident_sla_queue_v1";
const VIEW_KEY = "trident_sla_view_v1";
const THEME_KEY = "trident_theme_v1";
const ALERT_KEY = "trident_sla_alerts_v1";
let activeStorageUserId = "";

function scopedStorageKey(base: string) {
  return activeStorageUserId ? `${base}_${activeStorageUserId}` : null;
}

const PULL_MAX = 96;
const PULL_TRIGGER = 48;

type ViewMode = "card" | "compact";
type ThemeMode = "system" | "light" | "dark";
type AlertLevel = "60m" | "30m" | "over";
type QueuedOp = { id: string; method: "POST" | "DELETE"; body: unknown; ts: number };
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const HOLD_PRESETS = [
  "Menunggu akses gedung",
  "Menunggu pelanggan",
  "Gangguan PLN / cuaca",
  "Izin lokasi / keamanan",
  "Menunggu material / tim bantuan",
];

// Jam countdown bersama: hanya kartu yang menampilkan countdown yang render ulang tiap detik.
let liveNow = Date.now();
const tickSubs = new Set<() => void>();
let tickTimer: ReturnType<typeof setInterval> | undefined;

function subscribeTick(cb: () => void) {
  liveNow = Date.now();
  tickSubs.add(cb);
  if (tickTimer === undefined) {
    tickTimer = setInterval(() => {
      liveNow = Date.now();
      tickSubs.forEach((f) => f());
    }, 1000);
  }
  return () => {
    tickSubs.delete(cb);
    if (tickSubs.size === 0 && tickTimer !== undefined) {
      clearInterval(tickTimer);
      tickTimer = undefined;
    }
  };
}

const getLiveNow = () => liveNow;
const useLiveNow = () => useSyncExternalStore(subscribeTick, getLiveNow, getLiveNow);

function readCache(): Incident[] | null {
  try {
    const key = scopedStorageKey(CACHE_KEY);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Incident[]).map(normalizeIncident) : null;
  } catch {
    return null;
  }
}

function writeCache(list: Incident[]) {
  try {
    const key = scopedStorageKey(CACHE_KEY);
    if (key) localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore when storage is full or in private mode
  }
}

function readTeamCache(): Team[] | null {
  try {
    const key = scopedStorageKey(TEAM_CACHE_KEY);
    if (!key) return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Team[]).map(normalizeTeam) : null;
  } catch {
    return null;
  }
}

function writeTeamCache(list: Team[]) {
  try {
    const key = scopedStorageKey(TEAM_CACHE_KEY);
    if (key) localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore when storage is full or in private mode
  }
}

function readQueue(): QueuedOp[] {
  try {
    const key = scopedStorageKey(QUEUE_KEY);
    if (!key) return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedOp[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(q: QueuedOp[]) {
  try {
    const key = scopedStorageKey(QUEUE_KEY);
    if (!key) return;
    if (q.length) localStorage.setItem(key, JSON.stringify(q));
    else localStorage.removeItem(key);
  } catch {
    // abaikan
  }
}

// Satu AudioContext dipakai ulang: Safari membatasi jumlah context & menutupnya tiap alert membuat bunyi berikutnya gagal.
let alertCtx: AudioContext | null = null;

function alertAudioContext(): AudioContext | null {
  try {
    let ctx = alertCtx;
    if (!ctx || ctx.state === "closed") {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      ctx = new Ctx();
      alertCtx = ctx;
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

function playAlertTone(kind: "confirm" | "60m" | "30m" | "over") {
  try {
    const ctx = alertAudioContext();
    if (!ctx) return;
    const seq =
      kind === "over"
        ? [880, 660, 880]
        : kind === "30m"
          ? [740, 880]
          : kind === "60m"
            ? [660]
            : [523, 659];
    const now = ctx.currentTime;
    seq.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "over" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.15);
    });
  } catch {
    // abaikan jika audio diblokir browser
  }
}

function notifyBrowser(title: string, body: string) {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(title, { body, icon: "/icon-192.png", tag: title });
    }
  } catch {
    // abaikan jika browser tidak mendukung Notification constructor (mis. iOS non-PWA)
  }
}

function currentAlertLevel(i: Incident, now: number): AlertLevel | null {
  if (i.isResolved || i.isPaused || i.isArchived) return null;
  const rem = signedRemaining(i, now);
  if (rem <= 0) return "over";
  if (rem <= 1800) return "30m";
  if (rem <= 3600) return "60m";
  return null;
}

async function copyText(str: string): Promise<boolean> {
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

export default function Dashboard() {
  const router = useRouter();
  const [items, setItems] = useState<Incident[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [selectedAreaId, setSelectedAreaId] = useState("");
  const [me, setMe] = useState<SessionUser | null>(null);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [usersOpen, setUsersOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>("all");
  const [period, setPeriod] = useState<KpiPeriod>("all");
  const [sort, setSort] = useState<Sort>("urgent");
  const [viewMode, setViewMode] = useState<ViewMode>("card");
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "system";
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  });
  const [alertsOn, setAlertsOn] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [holdTarget, setHoldTarget] = useState<Incident | null>(null);
  const [editTarget, setEditTarget] = useState<Incident | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Incident | null>(null);

  const inflight = useRef(0);
  const flushing = useRef(false);
  const pulling = useRef(false);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const pullPx = useRef(0);
  const [pullHeight, setPullHeight] = useState(0);
  const itemsRef = useRef<Incident[]>([]);
  itemsRef.current = items;
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const alertedRef = useRef<Map<string, Set<AlertLevel>>>(new Map());
  const baselineSeeded = useRef(false);

  const say = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const unauth = useCallback(() => router.replace("/login"), [router]);

  const role = me?.role ?? null;
  const canTicket = role ? canManageIncidents(role) : false;
  const canTeam = role ? canManageTeams(role) : false;
  const canUsers = role ? canManageUsers(role) : false;

  const enqueue = useCallback((method: "POST" | "DELETE", body: unknown) => {
    const q = readQueue();
    q.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, method, body, ts: Date.now() });
    writeQueue(q);
    setPendingCount(q.length);
  }, []);

  const pull = useCallback(async () => {
    if (!activeStorageUserId) return;
    if (inflight.current > 0 || flushing.current || pulling.current) return;
    if (readQueue().length > 0) return; // Jangan timpa perubahan lokal yang belum tersinkron.
    pulling.current = true;
    try {
      const r = await fetch("/api/incidents", { cache: "no-store" });
      if (r.status === 401) return unauth();
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (inflight.current === 0 && readQueue().length === 0) {
        const raw = Array.isArray(j.incidents) ? (j.incidents as Incident[]) : [];
        const list = raw.map(normalizeIncident);
        const teamList = (Array.isArray(j.teams) ? (j.teams as Team[]) : []).map(normalizeTeam);
        itemsRef.current = list;
        setItems(list);
        const mergedTeams = adoptTicketTeams(list, teamList);
        setTeams(mergedTeams);
        writeTeamCache(mergedTeams);
        writeCache(list);
      }
      setOnline(true);
    } catch (e) {
      setOnline(false);
      // Tampilkan error hanya saat belum ada data sama sekali, bukan tiap 15 detik saat offline.
      if (itemsRef.current.length === 0) say(e instanceof Error ? e.message : "Gagal memuat data", true);
    } finally {
      pulling.current = false;
      setLoaded(true);
    }
  }, [say, unauth]);

  const flushQueue = useCallback(async (quiet = false) => {
    if (flushing.current) return;
    if (!readQueue().length) {
      setPendingCount(0);
      return;
    }
    flushing.current = true;
    setSyncing(true);
    let sent = 0;
    let dropped = 0;
    try {
      // Baca antrean ulang tiap putaran: perubahan yang masuk saat sync berjalan tidak boleh hilang.
      for (let guard = 0; guard < 200; guard++) {
        const op = readQueue()[0];
        if (!op) break;
        const r = await fetch("/api/incidents", {
          method: op.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(op.body),
        });
        if (r.status === 401) {
          unauth();
          return;
        }
        // 4xx (selain 401/429) berarti server menolak permanen: buang agar antrean tidak macet selamanya.
        const permanent = r.status >= 400 && r.status < 500 && r.status !== 429;
        if (!r.ok && !permanent) throw new Error("Sync gagal");
        const rest = readQueue().filter((x) => x.id !== op.id);
        writeQueue(rest);
        setPendingCount(rest.length);
        if (permanent) dropped++;
        else sent++;
      }
      setOnline(true);
      if (!quiet && (sent > 0 || dropped > 0)) {
        const parts: string[] = [];
        if (sent > 0) parts.push(`${sent} offline change(s) synced`);
        if (dropped > 0) parts.push(`${dropped} change(s) rejected by server and discarded`);
        say(`${parts.join(", ")}.`, dropped > 0);
      }
    } catch {
      setOnline(false);
    } finally {
      flushing.current = false;
      setSyncing(false);
      if (readQueue().length === 0) pull();
    }
  }, [pull, say, unauth]);

  useEffect(() => {
    // Muat preferensi UI & cache lokal di HP/browser
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "compact" || v === "card") setViewMode(v);
      if (localStorage.getItem(ALERT_KEY) === "1") setAlertsOn(true);
    } catch {
      // abaikan
    }

    const cached = readCache();
    if (cached && cached.length) {
      itemsRef.current = cached;
      setItems(cached);
      setLoaded(true);
    }
    const cachedTeams = readTeamCache();
    const mergedTeams = adoptTicketTeams(cached ?? [], cachedTeams ?? []);
    setTeams(mergedTeams);
    writeTeamCache(mergedTeams);
    const q = readQueue();
    setPendingCount(q.length);
    if (q.length) flushQueue(true);
    else pull();

    // Registrasi PWA service worker
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as InstallPromptEvent);
    };
    const onOnline = () => {
      setOnline(true);
      if (readQueue().length > 0) flushQueue();
      else pull();
    };
    const onOffline = () => setOnline(false);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        if (readQueue().length > 0) flushQueue(true);
        else pull();
      }
    };

    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVis);

    const t = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      if (readQueue().length > 0) flushQueue(true);
      else pull();
    }, 15000);

    return () => {
      clearInterval(t);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Terapkan tema (system / light / dark) dan ikuti perubahan tema HP saat mode system.
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // abaikan jika storage penuh / mode privat
    }
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/me", { cache: "no-store" });
        if (r.status === 401) return unauth();
        const j = await r.json();
        if (r.ok && j.user) {
          const user = j.user as SessionUser;
          activeStorageUserId = user.id;
          setMe(user);
          const ar = await fetch("/api/areas", { cache: "no-store" });
          const aj = await ar.json().catch(() => ({}));
          const available = Array.isArray(aj.areas) ? aj.areas as Area[] : [];
          setAreas(available);
          setSelectedAreaId(user.areaIds?.[0] || available[0]?.id || "");
          const cached = readCache();
          if (cached?.length) {
            itemsRef.current = cached;
            setItems(cached);
            setLoaded(true);
          }
          const cachedTeams = readTeamCache();
          const mergedTeams = adoptTicketTeams(cached ?? [], cachedTeams ?? []);
          setTeams(mergedTeams);
          writeTeamCache(mergedTeams);
          const queued = readQueue();
          setPendingCount(queued.length);
          if (queued.length) void flushQueue(true);
          else void pull();
        }
      } catch {
        // abaikan; dashboard tetap bisa coba load data
      }
    })();
  }, [adoptTicketTeams, flushQueue, pull, unauth]);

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
  }, [canUsers, usersOpen]);

  useEffect(() => {
    // Data turunan (KPI, urutan, jumlah tab) cukup segar tiap 15 detik; countdown kartu punya jam sendiri.
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  // Pengingat kritis (<=60m, <=30m) & Over SLA — dicek tiap detik, maksimal 1x per tiket per level
  useEffect(() => {
    if (!alertsOn || !loaded) return;
    const check = () => {
      const items = itemsRef.current;
      const now = Date.now();
      const map = alertedRef.current;
      if (!baselineSeeded.current) {
        for (const i of items) {
          const lvl = currentAlertLevel(i, now);
          if (lvl) {
            const s = map.get(i.id) ?? new Set<AlertLevel>();
            s.add(lvl);
            if (lvl === "over") { s.add("30m"); s.add("60m"); }
            else if (lvl === "30m") s.add("60m");
            map.set(i.id, s);
          }
        }
        baselineSeeded.current = true;
        return;
      }

      for (const i of items) {
        const lvl = currentAlertLevel(i, now);
        const seen = map.get(i.id);
        if (!lvl) {
          // Tiket tidak lagi kritis (mis. SLA diperpanjang / sudah selesai): hapus penanda agar bisa berbunyi lagi nanti.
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
          lvl === "over"
            ? `OVER SLA: ${i.ticket}`
            : lvl === "30m"
              ? `≤30 min left: ${i.ticket}`
              : `≤1 hour left: ${i.ticket}`;
        const detail = `${i.title} (${i.tim !== "-" ? i.tim : i.location})`;
        playAlertTone(lvl);
        notifyBrowser(`TRIDENT JKT · ${label}`, detail);
        say(`${label} — ${i.title}`, lvl === "over");
        break; // Maks 1 bunyi per detik agar tidak tumpang tindih
      }
    };
    check();
    const t = setInterval(check, 1000);
    return () => clearInterval(t);
  }, [alertsOn, loaded, say]);

  function switchView(mode: ViewMode) {
    setViewMode(mode);
    try { localStorage.setItem(VIEW_KEY, mode); } catch { /* abaikan */ }
  }

  async function toggleAlerts() {
    const next = !alertsOn;
    setAlertsOn(next);
    baselineSeeded.current = false;
    try { localStorage.setItem(ALERT_KEY, next ? "1" : "0"); } catch { /* abaikan */ }
    if (next) {
      playAlertTone("confirm");
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        await Notification.requestPermission().catch(() => {});
      }
      say("Pengingat SLA aktif (bunyi/notifikasi saat ≤1 jam, ≤30 menit, atau SLA terlewat).");
    } else {
      say("Pengingat SLA nonaktif.");
    }
  }

  async function triggerInstall() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice.catch(() => ({ outcome: "dismissed" }));
    if (res.outcome === "accepted") setInstallPrompt(null);
  }

  async function call(method: "POST" | "DELETE", body: unknown) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setOnline(false);
      enqueue(method, body);
      say("Offline — perubahan disimpan di perangkat ini dan disinkronkan saat online.");
      return;
    }
    inflight.current++;
    try {
      const r = await fetch("/api/incidents", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (r.status === 401) return unauth();
      if (r.status >= 400 && r.status < 500 && r.status !== 429) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setOnline(true);
        say(j.error ?? "Perubahan ditolak oleh server.", true);
        return;
      }
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? "Gagal menyimpan perubahan");
      }
      // Ada perangkat lain yang menyimpan versi lebih baru: ambil data server, jangan timpa.
      const j = (await r.json().catch(() => ({}))) as { conflicts?: Incident[] };
      if (method === "POST" && j.conflicts?.length) {
        setOnline(true);
        void pull();
        say(`${j.conflicts.length} tiket berubah di perangkat lain. Data terbaru dimuat.`, true);
        return;
      }
      setOnline(true);
    } catch {
      setOnline(false);
      enqueue(method, body);
      say("Koneksi terputus — perubahan masuk antrean dan disinkronkan saat online.");
    } finally {
      inflight.current--;
    }
  }

  // Tarik ke bawah untuk menyegarkan data (HP).
  useEffect(() => {
    let startY: number | null = null;
    const reset = () => {
      startY = null;
      pullPx.current = 0;
      setPullHeight(0);
    };
    const onStart = (e: TouchEvent) => {
      if (window.scrollY > 0 || e.touches.length !== 1) return;
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || window.scrollY > 0) {
        reset();
        return;
      }
      const px = Math.min(PULL_MAX, Math.round(dy * 0.5));
      pullPx.current = px;
      setPullHeight(px);
    };
    const onEnd = () => {
      const px = pullPx.current;
      reset();
      if (px < PULL_TRIGGER) return;
      say("Memperbarui data…");
      if (readQueue().length > 0) flushQueue();
      else void pull();
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", reset);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, [flushQueue, pull, say]);

  function ingest(raw: string): boolean {
    const ts = Date.now();
    if (!selectedAreaId) {
      say("Pilih area tiket terlebih dahulu.", true);
      return false;
    }
    const parsed = parseAll(raw, ts).map((item) => ({ ...item, areaId: selectedAreaId }));
    if (!parsed.length) {
      say("Teks tiket tidak terbaca. Pastikan format tiketnya benar.", true);
      return false;
    }
    const { list, touched, added, updated } = mergeIngest(itemsRef.current, parsed, ts);
    itemsRef.current = list;
    setItems(list);
    writeCache(list);
    if (filter === "resolved" || filter === "paused" || filter === "archived") setFilter("all");
    call("POST", { incidents: touched });
    const resolvedCount = touched.filter((t) => t.isResolved).length;
    if (added && updated) say(`+${added} tiket baru, ${updated} diperbarui.`);
    else if (added === 1 && resolvedCount === 1) say(`Tiket selesai ${touched[0].ticket} ditambahkan. Periksa waktu selesai sebelum mengarsipkan.`);
    else if (added === 1) say(`Countdown dimulai: ${touched[0].ticket}`);
    else if (added && resolvedCount === added) say(`+${added} tiket selesai ditambahkan. Periksa waktu selesai sebelum mengarsipkan.`);
    else if (added) say(`+${added} tiket ditambahkan dan countdown dimulai.`);
    else say(`${updated} tiket diperbarui.`);
    return true;
  }

  function addFromText() {
    if (ingest(text)) setText("");
  }

  async function addFromClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) return say("Clipboard kosong.", true);
      ingest(t);
    } catch {
      say("Clipboard tidak dapat dibaca. Tempel teks secara manual.", true);
    }
  }

  function mutate(id: string, fn: (i: Incident, ts: number) => Incident) {
    if (!canTicket) { say("Akun ini tidak punya izin mengubah tiket.", true); return; }
    const ts = Date.now();
    const cur = itemsRef.current.find((i) => i.id === id);
    if (!cur) return;
    const next = { ...fn({ ...cur }, ts), version: (cur.version ?? 0) + 1, updatedAt: ts };
    const out = itemsRef.current.map((i) => (i.id === id ? next : i));
    itemsRef.current = out;
    setItems(out);
    writeCache(out);
    call("POST", { incidents: [next] });
  }

  function mutateMany(ids: string[], fn: (i: Incident, ts: number) => Incident, msg: string) {
    if (!canTicket) { say("Akun ini tidak punya izin mengubah tiket.", true); return; }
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
    writeCache(nextList);
    call("POST", { incidents: touched });
    say(msg);
  }

  const startHold = (id: string, reason: string) => {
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
    say(clean ? `Tiket ditahan: ${clean}` : "Tiket ditahan.");
  };

  const resumeHold = (id: string) => {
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
  };

  const toggleResolve = (id: string) =>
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

  const toggleArchive = (id: string) => {
    const cur = itemsRef.current.find((x) => x.id === id);
    if (!cur) return;
    const archiving = !cur.isArchived;
    mutate(id, (i, ts) => {
      i.isArchived = archiving;
      i.archivedAt = archiving ? ts : null;
      return i;
    });
    say(archiving ? "Tiket diarsipkan dan tetap dihitung dalam KPI." : "Tiket dipulihkan dari arsip.");
  };

  function saveEdit(updated: Incident) {
    if (!canTicket) { say("Akun ini tidak punya izin mengubah tiket.", true); return; }
    const ts = Date.now();
    const next: Incident = { ...updated, version: (updated.version ?? 0) + 1, updatedAt: ts };
    const out = itemsRef.current.map((i) => (i.id === next.id ? next : i));
    itemsRef.current = out;
    setItems(out);
    writeCache(out);
    call("POST", { incidents: [next] });
    setEditTarget(null);
    say(`Perubahan tiket ${next.ticket} disimpan.`);
  }

  function remove(ids: string[], msg: string) {
    if (!canTicket) { say("Akun ini tidak punya izin mengubah tiket.", true); return; }
    if (!ids.length) return;
    const out = itemsRef.current.filter((i) => !ids.includes(i.id));
    itemsRef.current = out;
    setItems(out);
    writeCache(out);
    call("DELETE", { ids });
    say(msg);
  }

  async function copyFollowUp(i: Incident) {
    const ok = await copyText(buildFollowUpWA(i, Date.now(), teams));
    say(ok ? `Pesan tindak lanjut ${i.ticket} disalin.` : "Gagal menyalin pesan.", !ok);
  }

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
    router.replace("/login");
  }

  /** Semua tim yang dipakai tiket ikut jadi daftar tim, lalu disimpan sekali ke server. */
  function adoptTicketTeams(list: Incident[], current: Team[]): Team[] {
    const merged = teamsFromTickets(list, current);
    if (merged.length === current.length) return merged;
    const added = merged.slice(current.length);
    void fetch("/api/teams", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ teams: added }),
    })
      .then(async (r) => {
        if (r.status === 401) return unauth();
        if (!r.ok) throw new Error("Gagal menyimpan tim");
      })
      .catch(() => {
        // Diamkan: pull berikutnya akan mencoba lagi.
      });
    return merged;
  }

  function saveTeam(next: Team, msg: string) {
    if (!canTeam) { say("Akun ini tidak punya izin mengelola tim.", true); return; }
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
    // Ganti kode tim: tiket yang memakai kode lama ikut diperbarui (foreign key).
    if (before && before.code !== item.code) {
      const ids = itemsRef.current.filter((i) => (i.tim ?? "").trim() === before.code).map((i) => i.id);
      if (ids.length)
        mutateMany(ids, (i) => ({ ...i, tim: item.code }), `${ids.length} ticket(s) moved to ${item.code}.`);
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
          throw new Error(j.error ?? "Gagal menyimpan tim");
        }
        say(msg);
      })
      .catch((e) => {
        // Kembalikan daftar lokal agar tidak berbeda dari server.
        setTeams(prev);
        writeTeamCache(prev);
        say(e instanceof Error ? e.message : "Gagal menyimpan tim — coba lagi saat online.", true);
      });
  }

  function removeTeam(id: string) {
    if (!canTeam) { say("Akun ini tidak punya izin mengelola tim.", true); return; }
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
        if (!r.ok) throw new Error("Gagal menghapus tim");
        say(`Tim ${cur.name} dihapus.`);
      })
      .catch(() => {
        setTeams(prev);
        writeTeamCache(prev);
        say("Gagal menghapus tim — coba lagi saat online.", true);
      });
  }

  function goHome() {
    setFilter("all");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function focusPaste() {
    pasteRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    pasteRef.current?.focus();
  }

  const periodItems = useMemo(() => filterByPeriod(items, period, now), [items, period, now]);
  const periodLabel = KPI_PERIODS.find((p) => p.key === period)?.label ?? "All";
  const kAll = useMemo(() => kpiAll(periodItems, now), [periodItems, now]);
  const kTeams = useMemo(
    () => kpiByTeam(periodItems, now, activeTeams(teams)),
    [periodItems, now, teams],
  );
  const c = useMemo(() => counts(items, now), [items, now]);
  const list = useMemo(() => visible(items, filter, sort, query, now), [items, filter, sort, query, now]);
  const resolvedActiveIds = items.filter((i) => i.isResolved && !i.isArchived).map((i) => i.id);

  async function copyKpiWA() {
    const ok = await copyText(buildKpiRecapWA(kAll, kTeams, periodLabel, Date.now()));
    say(ok ? `Rekap KPI (${periodLabel}) disalin.` : "Gagal menyalin rekap.", !ok);
  }

  async function copyTeamWA(t: TeamKpi) {
    const ok = await copyText(buildTeamAppreciationWA(t, periodLabel, Date.now()));
    say(ok ? `Pesan apresiasi untuk ${t.team} disalin.` : "Gagal menyalin pesan.", !ok);
  }

  function exportCsv() {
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
  }

  return (
    <div className="wrap">
      {pullHeight > 0 && (
        <div className="ptr" style={{ height: pullHeight }}>
          <span className={`ptr-ico${pullHeight >= PULL_TRIGGER ? " ready" : ""}`}>↓</span>
          {pullHeight >= PULL_TRIGGER ? "Lepas untuk memperbarui" : "Tarik ke bawah untuk memperbarui"}
        </div>
      )}
      <header className="bar">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v18" />
              <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
              <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-title">TRIDENT JKT</span>
          </div>
        </div>
        <div className="bar-right">
          {installPrompt && (
            <button className="btn sm install-btn wide-redundant" onClick={triggerInstall}>Pasang aplikasi</button>
          )}
          {me && <span className="sync-stat" title={me.username}>{roleLabel(me.role)}{me.areaIds.length ? ` · ${me.areaIds.map((id) => areas.find((area) => area.id === id)?.code ?? id).join(", ")}` : " · Semua area"}</span>}
          {canTeam && <button className="btn sm teams-btn" onClick={() => setTeamsOpen(true)}>Tim</button>}
          {canUsers && <button className="btn sm users-btn" onClick={() => setUsersOpen(true)}>Akun</button>}
          <button className="btn sm settings-btn" onClick={() => setMoreOpen(true)}>Pengaturan</button>
          {pendingCount > 0 ? (
            <button className="sync-pill" onClick={() => flushQueue()} disabled={syncing}>
              <span className="dot off" />
              {syncing ? "Menyinkronkan…" : `Antrean (${pendingCount})`}
            </button>
          ) : (
            <span className="sync-stat">
              <span className={`dot ${online ? "" : "off"}`} />
              {online ? "Tersinkron" : "Offline"}
            </span>
          )}
          <button className="btn sm wide-redundant" onClick={() => { void flushQueue(); void pull(); }} disabled={syncing}>{syncing ? "Menyinkronkan…" : "Segarkan"}</button>
          <button className="btn sm wide-redundant" onClick={() => setSignOutOpen(true)}>Keluar</button>
        </div>
        <p className="motto">
            <span>Barat</span>
            <i>·</i>
            <span>Utara</span>
            <i>·</i>
            <span>Pusat</span>
            <i>—</i>
            <b>Lebih baik</b>
        </p>
      </header>

      <KpiPanel
        all={kAll}
        period={period}
        onPeriod={setPeriod}
        onCopyWA={copyKpiWA}
        onExportCsv={exportCsv}
      />

      {canTicket ? (
      <section className="paste">
        {areas.length > 1 ? (
          <label className="hint" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            Area tiket
            <select className="field" value={selectedAreaId} onChange={(e) => setSelectedAreaId(e.target.value)} style={{ width: "auto", minWidth: 120 }}>
              {areas.map((area) => <option key={area.id} value={area.id}>{area.code}</option>)}
            </select>
          </label>
        ) : (
          <div className="hint" style={{ marginBottom: 10 }}>Area: {areas[0]?.code ?? "—"}</div>
        )}
        <textarea
          ref={pasteRef}
          placeholder="Tempel teks tiket dari WhatsApp di sini…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="paste-actions">
          <span className="hint">Countdown SLA 6 jam dimulai dari waktu tiket dibuka.</span>
          <div className="row">
            <button className="btn" onClick={addFromClipboard}>Dari clipboard</button>
            <button className="btn primary" onClick={addFromText} disabled={!text.trim()}>Tambah tiket</button>
          </div>
        </div>
      </section>
      ) : (
        <div className="toast" style={{ marginTop: 14 }}>
          Mode pemantauan: akun <b>{roleLabel((me?.role || "LEADER_AREA") as Role)}</b> dapat mengelola data sesuai area dan hak akses.
        </div>
      )}

      {toast && <div className={`toast ${toast.err ? "err" : ""}`}>{toast.msg}</div>}

      <FilterBreakdown counts={c} active={filter} onSelect={setFilter} />

      <div className="tools">
        <input type="search" placeholder="Cari tiket, lokasi, perangkat, PIC, tim, atau catatan…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="urgent">Paling mendesak</option>
          <option value="newest">Terbaru</option>
          <option value="ticket">Nomor tiket</option>
        </select>
        <div className="seg view-seg" role="tablist" aria-label="Mode tampilan">
          <button className={`seg-btn ${viewMode === "card" ? "on" : ""}`} onClick={() => switchView("card")}>Kartu</button>
          <button className={`seg-btn ${viewMode === "compact" ? "on" : ""}`} onClick={() => switchView("compact")}>Ringkas</button>
        </div>
        {resolvedActiveIds.length > 0 && (
          <button
            className="btn"
            onClick={() =>
              mutateMany(
                resolvedActiveIds,
                (i, ts) => ({ ...i, isArchived: true, archivedAt: ts }),
                `${resolvedActiveIds.length} done ticket(s) archived (still counted in KPI).`,
              )
            }
          >
            Arsipkan selesai ({resolvedActiveIds.length})
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <p>
            {!loaded
              ? "Memuat…"
              : filter === "archived"
                ? "Belum ada tiket di arsip."
                : items.length
                  ? "Tidak ada tiket yang cocok."
                  : "Belum ada tiket."}
          </p>
          {loaded && !items.length && (
            <button className="btn" onClick={() => ingest(SAMPLE_TEXT)}>Muat contoh tiket</button>
          )}
        </div>
      ) : viewMode === "compact" ? (
        <div className="compact-list">
          {list.map((i) => (
            <CompactRow
              key={i.id}
              i={i}
              expanded={open === i.id}
              onExpand={() => setOpen(open === i.id ? null : i.id)}
              onPause={() => (i.isPaused ? resumeHold(i.id) : setHoldTarget(i))}
              onResolve={() => toggleResolve(i.id)}
              onArchive={() => toggleArchive(i.id)}
              onCopyWA={() => copyFollowUp(i)}
              onEdit={() => setEditTarget(i)}
              onDelete={() => setDeleteTarget(i)}
            />
          ))}
        </div>
      ) : (
        <div className="grid">
          {list.map((i) => (
            <Card
              key={i.id}
              i={i}
              expanded={open === i.id}
              onExpand={() => setOpen(open === i.id ? null : i.id)}
              onPause={() => (i.isPaused ? resumeHold(i.id) : setHoldTarget(i))}
              onResolve={() => toggleResolve(i.id)}
              onArchive={() => toggleArchive(i.id)}
              onCopyWA={() => copyFollowUp(i)}
              onEdit={() => setEditTarget(i)}
              onDelete={() => setDeleteTarget(i)}
            />
          ))}
        </div>
      )}

      <LeaderboardPanel teams={kTeams} onCopyTeamWA={copyTeamWA} />

      {holdTarget && (
        <HoldModal
          incident={holdTarget}
          onClose={() => setHoldTarget(null)}
          onConfirm={(reason) => startHold(holdTarget.id, reason)}
        />
      )}

      {editTarget && (
        <EditModal
          incident={editTarget}
          teams={teams}
          areas={areas}
          canReassignArea={me?.role === "SUPER_ADMIN"}
          onClose={() => setEditTarget(null)}
          onSave={saveEdit}
        />
      )}

      {teamsOpen && (
        <TeamsModal
          teams={teams}
          areas={areas}
          defaultAreaId={selectedAreaId}
          onClose={() => setTeamsOpen(false)}
          onSave={saveTeam}
          onDelete={removeTeam}
        />
      )}

      {usersOpen && me && (
        <UsersModal
          me={me}
          users={users}
          areas={areas}
          onClose={() => setUsersOpen(false)}
          onSaved={(u) => setUsers((prev) => { const n=[...prev.filter(x=>x.id!==u.id), u]; return n.sort((a,b)=>a.name.localeCompare(b.name)); })}
          onDeleted={(id) => setUsers((prev) => prev.filter((u) => u.id !== id))}
          onError={(msg) => say(msg, true)}
          onInfo={(msg) => say(msg)}
        />
      )}

      {signOutOpen && (
        <ConfirmSignOutModal
          onClose={() => setSignOutOpen(false)}
          onConfirm={() => {
            setSignOutOpen(false);
            void logout();
          }}
        />
      )}

      {moreOpen && (
        <MoreModal
          alertsOn={alertsOn}
          theme={theme}
          canInstall={!!installPrompt}
          canManageTeams={canTeam}
          canManageUsers={canUsers}
          onInstall={() => void triggerInstall()}
          onManageTeams={() => { setMoreOpen(false); setTeamsOpen(true); }}
          onManageUsers={() => { setMoreOpen(false); setUsersOpen(true); }}
          onToggleAlerts={() => void toggleAlerts()}
          onTheme={setTheme}
          onSignOut={() => {
            setMoreOpen(false);
            setSignOutOpen(true);
          }}
          onClose={() => setMoreOpen(false)}
        />
      )}

      {deleteTarget && (
        <ConfirmDeleteModal
          incident={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            remove([id], "Ticket archived; audit and KPI history are retained.");
          }}
        />
      )}

      <nav className="bottom-nav">
        <button className={filter === "all" ? "on" : ""} onClick={goHome}>
          <svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" /></svg>
          Beranda
        </button>
        <button className={filter === "active" ? "on" : ""} onClick={() => setFilter("active")}>
          <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
          Tiket
        </button>
        {canTicket ? (
          <button className="nav-main" onClick={focusPaste} title="Tambah tiket">
            <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
            Input
          </button>
        ) : (
          <button className="nav-main" onClick={() => setMoreOpen(true)} title="Pengaturan">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1z" /></svg>
            Menu
          </button>
        )}
        {canUsers ? (
          <button onClick={() => setUsersOpen(true)}>
            <svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="8.5" cy="7" r="3.5" /><path d="M20 8v6M17 11h6" /></svg>
            Akun
          </button>
        ) : canTeam ? (
          <button onClick={() => setTeamsOpen(true)}>
            <svg viewBox="0 0 24 24"><path d="M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3 2.2-5 5-5s5 2 5 5M13 20c0-3 2.2-5 5-5" /></svg>
            Tim
          </button>
        ) : (
          <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
            <svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            Atas
          </button>
        )}
        <button onClick={() => setMoreOpen(true)}>
          <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1z" /></svg>
          Pengaturan
        </button>
      </nav>
    </div>
  );
}

const fmtPct = (v: number | null) => (v == null ? "–" : `${v.toFixed(v === 100 ? 0 : 1)}%`);
const kpiTone = (v: number | null) => (v == null ? "na" : v >= SLA_TARGET ? "good" : "bad");

function KpiPanel({
  all,
  period,
  onPeriod,
  onCopyWA,
  onExportCsv,
}: {
  all: Kpi;
  period: KpiPeriod;
  onPeriod: (p: KpiPeriod) => void;
  onCopyWA: () => void;
  onExportCsv: () => void;
}) {
  const neededArea = neededForSlaTarget(all.met, all.breached);

  return (
    <section className="kpi">
      <div className="kpi-head">
        <div>
          <div className="kpi-title">Ringkasan SLA & Tiket</div>
          <div className="kpi-target">Target SLA {SLA_TARGET}% · termasuk tiket yang diarsipkan</div>
        </div>
        <div className="kpi-controls">
          <div className="seg" role="tablist" aria-label="Periode KPI">
            {KPI_PERIODS.map((p) => (
              <button
                key={p.key}
                className={`seg-btn ${period === p.key ? "on" : ""}`}
                onClick={() => onPeriod(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="row">
            <button className="btn sm" onClick={onCopyWA}>Salin rekap WA</button>
            <button className="btn sm" onClick={onExportCsv}>Ekspor CSV</button>
          </div>
        </div>
      </div>

      <div className="kpi-main">
        <div className={`kpi-big k-${kpiTone(all.pct)}`}>
          <span className="kpi-num">{fmtPct(all.pct)}</span>
          <span className="kpi-lbl">
            {all.pct == null
              ? "Belum ada tiket selesai"
              : all.pct >= SLA_TARGET
                ? "Target tercapai"
                : `Perlu ${neededArea} tiket tepat waktu lagi untuk mencapai ${SLA_TARGET}%`}
          </span>
          <div className="kpi-bar">
            <i style={{ width: `${all.pct ?? 0}%` }} />
            <u style={{ left: `${SLA_TARGET}%` }} />
          </div>
        </div>
        <div className="kpi-stats">
          <div><b>{all.total}</b><span>Total tiket</span></div>
          <div className="s-good"><b>{all.met}</b><span>Sesuai SLA</span></div>
          <div className="s-bad"><b>{all.breached}</b><span>Terlambat</span></div>
          <div><b>{formatDurationShort(all.mttrSeconds)}</b><span>MTTR</span></div>
          <div><b>{all.running}</b><span>Berjalan</span></div>
          <div><b>{all.paused}</b><span>Ditahan</span></div>
        </div>
      </div>
    </section>
  );
}

function LeaderboardPanel({ teams, onCopyTeamWA }: { teams: TeamKpi[]; onCopyTeamWA: (t: TeamKpi) => void }) {
  const topTeam = teams.find((t) => t.rank === 1 && (t.pct ?? 0) >= SLA_TARGET);
  const onTargetCount = teams.filter((t) => (t.pct ?? 0) >= SLA_TARGET).length;

  return (
    <section className="kpi">
      <div className="team-sec-head">
        <div className="kpi-title">Peringkat Tim</div>
        {teams.length > 0 && (
          <span className="team-sec-meta">
             {onTargetCount} dari {teams.length} tim mencapai target ≥{SLA_TARGET}%
          </span>
        )}
      </div>

      {topTeam && (
        <div className="spotlight">
          <div className="spot-left">
            <div className="spot-badge">Performa tertinggi · #{topTeam.rank}</div>
            <div className="spot-name" title={topTeam.team}>{topTeam.team}</div>
            <div className="spot-meta">
              <b>{fmtPct(topTeam.pct)} SLA</b> · {topTeam.met} tiket tepat waktu · MTTR {formatDurationShort(topTeam.mttrSeconds)} · {topTeam.tierLabel}
            </div>
          </div>
          <button className="btn sm wa spot-btn" onClick={() => onCopyTeamWA(topTeam)}>
            Salin apresiasi (WA)
          </button>
        </div>
      )}

      {teams.length === 0 ? (
        <div className="kpi-empty">Belum ada data tim pada periode ini.</div>
      ) : (
        <div className="team-grid">
          {teams.map((t) => {
            const rankClass =
              t.rank === 1 && (t.pct ?? 0) >= SLA_TARGET
                ? "rk-1"
                : t.rank === 2 && (t.pct ?? 0) >= SLA_TARGET
                  ? "rk-2"
                  : t.rank === 3 && (t.pct ?? 0) >= SLA_TARGET
                    ? "rk-3"
                    : "";
            return (
              <div key={t.team} className={`team tier-${t.tier}`}>
                <div className="team-top">
                  <div className="team-id">
                    {t.rank != null && <span className={`rank-pill ${rankClass}`}>#{t.rank}</span>}
                    <span className="team-name" title={t.team}>{t.team}</span>
                    {t.code !== t.team && <span className="team-code" title="Kode tim">{t.code}</span>}
                  </div>
                  <span className={`team-pct tier-txt-${t.tier}`}>{fmtPct(t.pct)}</span>
                </div>

                <div className="team-tier-row">
                  <span className={`tier-badge tb-${t.tier}`}>{t.tierLabel}</span>
                  <button
                    className="team-wa-btn"
                    onClick={() => onCopyTeamWA(t)}
                    title="Salin pesan apresiasi WhatsApp untuk tim ini"
                  >
                    WA ↗
                  </button>
                </div>

                <div className="kpi-bar sm">
                  <i className={`tb-fill-${t.tier}`} style={{ width: `${t.pct ?? 0}%` }} />
                  <u style={{ left: `${SLA_TARGET}%` }} />
                </div>

                <div className="team-stats">
                  {t.met} tepat waktu · {t.breached} lewat SLA · {t.running + t.paused} berjalan · MTTR {formatDurationShort(t.mttrSeconds)}
                </div>

                <div className="team-motiv" title={t.motivation}>{t.motivation}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

type ItemActions = {
  i: Incident;
  expanded: boolean;
  onExpand: () => void;
  onPause: () => void;
  onResolve: () => void;
  onArchive: () => void;
  onCopyWA: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

const OPEN_SRC_EN: Record<string, string> = {
  "Open Date/Time": "Tanggal/jam buka",
  "Log Awal": "Catatan awal",
  "ID Tiket": "Ticket ID",
  "Waktu Paste": "Waktu input",
  Manual: "Manual",
};
const kindLabel = (k: string) => (k === "TIKET" ? "TIKET" : k);

function DetailBody({ i }: { i: Incident }) {
  const mapsUrl = toMapsLink(i.address, i.location);
  const waUrl = toWaLink(i.contact);
  return (
    <div className="detail">
      <div><b>Port/PON:</b> {i.portPon}</div>
      {i.crt && <div><b>CRT:</b> {i.crt}</div>}
      {i.contact && (
        <div>
          <b>Kontak:</b> {i.contact}{" "}
          {waUrl && (
            <a className="ext-link" href={waUrl} target="_blank" rel="noreferrer">
              Chat WA ↗
            </a>
          )}
        </div>
      )}
      {i.address && (
        <div className="addr">
          {i.address}{" "}
          {mapsUrl && (
            <a className="ext-link" href={mapsUrl} target="_blank" rel="noreferrer">
              Google Maps ↗
            </a>
          )}
        </div>
      )}
      {!i.address && mapsUrl && (
        <div>
          <a className="ext-link" href={mapsUrl} target="_blank" rel="noreferrer">
            Find location on Google Maps ↗
          </a>
        </div>
      )}
      {i.notes && (
        <div className="note-box">
          <b>Catatan PIC:</b> {i.notes}
        </div>
      )}
      <div className="addr">Sumber waktu buka: {OPEN_SRC_EN[i.openTimeSource] ?? i.openTimeSource} · SLA {i.slaHours} jam</div>
      {(i.createdByName || i.updatedByName) && (
        <div className="addr">
          Diinput oleh <b>{i.createdByName ?? "Tidak diketahui"}</b>
          {i.updatedByName && <> · Terakhir diubah oleh <b>{i.updatedByName}</b></>}
        </div>
      )}
      {i.activity && i.activity.length > 0 && (
        <>
          <h4>Riwayat perubahan ({i.activity.length})</h4>
          <ul>
            {[...i.activity].reverse().map((entry) => (
              <li key={entry.id}>{fmtWIB(entry.at)} · <b>{entry.actorName}</b> · {entry.summary}</li>
            ))}
          </ul>
        </>
      )}
      {i.holdHistory && i.holdHistory.length > 0 && (
        <>
          <h4>Riwayat penahanan ({i.holdHistory.length})</h4>
          <ul>
            {i.holdHistory.map((h, k) => (
              <li key={k}>
                {fmtWIB(h.startedAt)} – {h.endedAt ? fmtWIB(h.endedAt) : "now"}: {h.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      {i.complaints.length > 0 && (
        <>
          <h4>Keluhan ({i.complaints.length})</h4>
          <ul>{i.complaints.map((x, k) => <li key={k}>{x}</li>)}</ul>
        </>
      )}
      {i.actionItems.length > 0 && (
        <>
          <h4>Tindak lanjut</h4>
          <ul>{i.actionItems.map((x, k) => <li key={k}>{x}</li>)}</ul>
        </>
      )}
    </div>
  );
}

function CompactRow(p: ItemActions) {
  const { i } = p;
  const now = useLiveNow();
  const t = tone(i, now);
  return (
    <article className={`crow t-${t}`}>
      <div className="crow-main">
        <div className="crow-info" onClick={p.onExpand}>
          <div className="crow-top">
            <span className="kind">{kindLabel(i.kind)}</span>
            <span className="crow-ticket" title={i.ticket}>{i.ticket}</span>
            <span className={`badge${i.isResolved && isLate(i, now) ? " b-over" : ""}`}>{badge(i, now)}</span>
            {i.isPaused && i.holdReason && <span className="crow-hold" title={i.holdReason}>Ditahan: {i.holdReason}</span>}
          </div>
          <div className="crow-title" title={i.title}>{i.title}</div>
          <div className="crow-sub">
            <span title={i.location}>{i.location}</span>
            <span title={i.tim}>· {i.tim}</span>
            {i.createdByName && <span>· Input oleh {i.createdByName}</span>}
            <span>· Dibuka {fmtWIB(i.openedAt)}</span>
            {i.isResolved && i.resolvedAt && <span>· Selesai {fmtWIB(i.resolvedAt)}</span>}
          </div>
        </div>
        <div className="crow-right">
          <div className="crow-count">{countdown(i, now)}</div>
          <div className="crow-elapsed">Berjalan {elapsedLabel(i, now)}</div>
          <div className="crow-actions">
            <button className="btn sm wa" onClick={p.onCopyWA}>FU WhatsApp</button>
            {!i.isResolved && (
              <button className="btn sm" onClick={p.onPause}>{i.isPaused ? "Lanjutkan" : "Tahan"}</button>
            )}
            <button className="btn sm" onClick={p.onResolve}>{i.isResolved ? "Buka kembali" : "Selesai"}</button>
            {(i.isResolved || i.isArchived) && (
              <button className="btn sm" onClick={p.onArchive}>{i.isArchived ? "Pulihkan" : "Arsipkan"}</button>
            )}
            <button className="btn sm" onClick={p.onEdit}>Ubah</button>
            <button className="btn sm" onClick={p.onExpand}>{p.expanded ? "Tutup" : "Detail"}</button>
            {!i.isResolved && !i.isArchived && <button className="btn sm danger" onClick={p.onDelete}>Arsipkan</button>}
          </div>
        </div>
      </div>
      {p.expanded && <DetailBody i={i} />}
    </article>
  );
}

function Card(p: ItemActions) {
  const { i } = p;
  const now = useLiveNow();
  const t = tone(i, now);
  const rem = signedRemaining(i, now);
  const deadline = i.openedAt + i.slaHours * 3600_000 + totalPausedSec(i, now) * 1000;

  return (
    <article className={`card t-${t}`}>
      <div className="card-top">
        <span className="kind">{kindLabel(i.kind)}</span>
        <span className={`badge${i.isResolved && isLate(i, now) ? " b-over" : ""}`}>{badge(i, now)}</span>
      </div>
      <div className="ticket" title={i.ticket}>
        {i.ticket}{i.secondaryTicket ? ` / ${i.secondaryTicket}` : ""}
      </div>
      <h3 className="title" title={i.title}>{i.title}</h3>

      <div className="count">{countdown(i, now)}</div>
      <div className="meter"><i style={{ width: `${Math.round(progress(i, now) * 100)}%` }} /></div>
      <div className="count-sub">
        <span>Dibuka {fmtWIB(i.openedAt)}</span>
        <span>
          {i.isResolved && i.resolvedAt
            ? `Selesai ${fmtWIB(i.resolvedAt)}`
            : rem > 0
              ? `Batas ${fmtWIB(deadline)}`
              : "SLA terlewat"}
        </span>
      </div>
      <div className="elapsed">
        Berjalan <b>{elapsedLabel(i, now)}</b>
        {i.isPaused && <span className="elapsed-hold">· Ditahan {formatDurationShort(Math.round(totalPausedSec(i, now)))}</span>}
      </div>

      {i.isPaused && i.holdReason && (
        <div className="hold-pill" title={i.holdReason}>Ditahan: {i.holdReason}</div>
      )}

      <div className="meta">
        <div><span>Lokasi</span><b title={i.location}>{i.location}</b></div>
        <div><span>Dampak</span><b>{i.impact} pengguna</b></div>
        <div><span>Perangkat</span><b title={i.device}>{i.device}</b></div>
        <div><span>PIC</span><b title={i.pic}>{i.pic}</b></div>
        <div><span>Area</span><b>{i.areaId?.toUpperCase() ?? "Belum dipetakan"}</b></div>
        <div><span>Diinput oleh</span><b title={i.createdByName}>{i.createdByName ?? "Belum tercatat"}</b></div>
        <div style={{ gridColumn: "1 / -1" }}><span>Kode tim</span><b title={i.tim}>{i.tim}</b></div>
      </div>

      <div className="actions">
        <button className="btn sm wa" onClick={p.onCopyWA}>FU WhatsApp</button>
        {!i.isResolved && (
          <button className="btn sm" onClick={p.onPause}>{i.isPaused ? "Lanjutkan" : "Tahan"}</button>
        )}
        <button className="btn sm" onClick={p.onResolve}>{i.isResolved ? "Buka kembali" : "Selesai"}</button>
        {(i.isResolved || i.isArchived) && (
          <button className="btn sm" onClick={p.onArchive}>{i.isArchived ? "Pulihkan" : "Arsipkan"}</button>
        )}
        <button className="btn sm" onClick={p.onEdit}>Ubah</button>
        <button className="btn sm" onClick={p.onExpand}>{p.expanded ? "Tutup" : "Detail"}</button>
        {!i.isResolved && !i.isArchived && <button className="btn sm danger" onClick={p.onDelete}>Arsipkan</button>}
      </div>

      {p.expanded && <DetailBody i={i} />}
    </article>
  );
}

function HoldModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Tahan tiket · {incident.ticket}</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">Catat alasan penahanan untuk riwayat SLA.</p>
        <div className="chips">
          {HOLD_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={`chip ${reason === p ? "on" : ""}`}
              onClick={() => setReason(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <input
          className="field"
          placeholder="Atau tulis alasan lain…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          autoFocus
        />
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn primary" onClick={() => onConfirm(reason)}>Mulai tahan</button>
        </div>
      </div>
    </div>
  );
}

function EditModal({
  incident,
  teams,
  areas,
  canReassignArea,
  onClose,
  onSave,
}: {
  incident: Incident;
  teams: Team[];
  areas: Area[];
  canReassignArea: boolean;
  onClose: () => void;
  onSave: (updated: Incident) => void;
}) {
  const [title, setTitle] = useState(incident.title);
  const [tim, setTim] = useState(incident.tim === "-" ? "" : incident.tim);
  const [pic, setPic] = useState(incident.pic === "-" ? "" : incident.pic);
  const [location, setLocation] = useState(incident.location === "-" ? "" : incident.location);
  const [device, setDevice] = useState(incident.device === "-" ? "" : incident.device);
  const [portPon, setPortPon] = useState(incident.portPon === "-" ? "" : incident.portPon);
  const [slaHours, setSlaHours] = useState(String(incident.slaHours));
  const [openWib, setOpenWib] = useState(() => toWibInputValue(incident.openedAt));
  const [isResolved, setIsResolved] = useState(incident.isResolved);
  const [closeWib, setCloseWib] = useState(() => toWibInputValue(incident.resolvedAt ?? Date.now()));
  const [holdMins, setHoldMins] = useState(() => String(Math.round(totalPausedSec(incident, Date.now()) / 60)));
  const [notes, setNotes] = useState(incident.notes ?? "");
  const [areaId, setAreaId] = useState(incident.areaId || "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsedOpen = fromWibInputValue(openWib);
    const parsedClose = isResolved ? fromWibInputValue(closeWib) : null;
    const parsedSla = parseFloat(slaHours);
    const parsedHold = parseFloat(holdMins);
    const validSla = Number.isFinite(parsedSla) && parsedSla > 0 && parsedSla <= 168 ? parsedSla : incident.slaHours;
    const validHoldSec = Number.isFinite(parsedHold) && parsedHold >= 0 ? Math.round(parsedHold * 60) : Math.round(totalPausedSec(incident, Date.now()));
    const openChanged = parsedOpen !== null && Math.abs(parsedOpen - incident.openedAt) >= 60_000;
    const nextOpen = openChanged && parsedOpen !== null ? parsedOpen : incident.openedAt;
    // Isian "Total Hold" sudah termasuk sesi Hold yang berjalan; sesi baru dimulai dari sekarang
    // agar waktunya tidak terhitung dua kali.
    const endedAt = Date.now();
    onSave({
      ...incident,
      areaId: canReassignArea ? areaId : incident.areaId,
      title: title.trim() || incident.title,
      tim: tim.trim() || "-",
      pic: pic.trim() || "-",
      location: location.trim() || "-",
      device: device.trim() || "-",
      portPon: portPon.trim() || "-",
      slaHours: validSla,
      openedAt: nextOpen,
      openTimeSource: openChanged ? "Manual" : incident.openTimeSource,
      pausedSeconds: validHoldSec,
      isResolved,
      resolvedAt: isResolved ? Math.max(parsedClose ?? incident.resolvedAt ?? Date.now(), nextOpen) : null,
      restoredAt: isResolved ? null : incident.restoredAt ?? null,
      status: isResolved ? "CLOSED" : incident.status === "CLOSED" || incident.status === "DONE" ? "DOWN" : incident.status,
      isPaused: isResolved ? false : incident.isPaused,
      pauseStartedAt: isResolved || !incident.isPaused ? null : endedAt,
      holdReason: isResolved ? "" : incident.holdReason,
      holdHistory: isResolved
        ? (incident.holdHistory ?? []).map((h) => (h.endedAt == null ? { ...h, endedAt } : h))
        : incident.holdHistory,
      notes: notes.trim(),
    });
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal modal-lg" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Ubah tiket · {incident.ticket}</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <div className="form-grid">
          <label>
            <span>Area tiket</span>
            {canReassignArea ? (
              <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)} required>
                <option value="">Pilih area</option>
                {areas.map((area) => <option key={area.id} value={area.id}>{area.code}</option>)}
              </select>
            ) : <input className="field" value={areas.find((area) => area.id === incident.areaId)?.code ?? "Belum dipetakan"} readOnly />}
          </label>
          <label className="full">
            <span>Judul / lokasi</span>
            <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="full">
            <span>Kode tim</span>
            <input
              className="field"
              list="team-options"
              placeholder="Pilih atau masukkan kode tim"
              value={tim}
              onChange={(e) => setTim(e.target.value)}
            />
            <datalist id="team-options">
              {activeTeams(teams).map((t) => (
                <option key={t.id} value={t.code}>{teamLabel(t)}</option>
              ))}
            </datalist>
          </label>
          <label>
            <span>PIC</span>
            <input className="field" value={pic} onChange={(e) => setPic(e.target.value)} />
          </label>
          <label>
            <span>Lokasi</span>
            <input className="field" value={location} onChange={(e) => setLocation(e.target.value)} />
          </label>
          <label>
            <span>Perangkat / OLT</span>
            <input className="field" value={device} onChange={(e) => setDevice(e.target.value)} />
          </label>
          <label>
            <span>Port / PON</span>
            <input className="field" value={portPon} onChange={(e) => setPortPon(e.target.value)} />
          </label>
          <label>
            <span>Waktu buka (WIB)</span>
            <input type="datetime-local" className="field" value={openWib} onChange={(e) => setOpenWib(e.target.value)} />
          </label>
          <label>
            <span>Target SLA (jam)</span>
            <input type="number" step="0.5" min="0.5" max="168" className="field" value={slaHours} onChange={(e) => setSlaHours(e.target.value)} />
          </label>
          <label>
            <span>Total ditahan (menit)</span>
            <input type="number" min="0" max="10080" className="field" value={holdMins} onChange={(e) => setHoldMins(e.target.value)} />
          </label>
          <label>
            <span>Status tiket</span>
            <button
              type="button"
              className={`btn ${isResolved ? "wa" : ""}`}
              style={{ height: 40 }}
              onClick={() => setIsResolved((v) => !v)}
            >
              {isResolved ? "Selesai" : "Masih aktif"}
            </button>
          </label>
          {isResolved && (
            <label className="full">
              <span>Waktu selesai (WIB)</span>
              <input type="datetime-local" className="field" value={closeWib} onChange={(e) => setCloseWib(e.target.value)} />
            </label>
          )}
          <label className="full">
            <span>Catatan PIC</span>
            <textarea className="field" rows={3} placeholder="Koordinasi, akses, kendala…" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button type="submit" className="btn primary">Simpan perubahan</button>
        </div>
      </form>
    </div>
  );
}

function ConfirmDeleteModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Arsipkan tiket {incident.ticket}?</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Tiket akan disembunyikan dari daftar aktif, tetapi riwayat perubahan dan KPI tetap tersimpan.
        </p>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn danger" onClick={onConfirm}>Arsipkan tiket</button>
        </div>
      </div>
    </div>
  );
}


function TeamsModal({
  teams,
  areas,
  defaultAreaId,
  onClose,
  onSave,
  onDelete,
}: {
  teams: Team[];
  areas: Area[];
  defaultAreaId: string;
  onClose: () => void;
  onSave: (team: Team, msg: string) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState<Team | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [members, setMembers] = useState("");
  const [areaId, setAreaId] = useState(defaultAreaId);

  function reset() {
    setEditing(null);
    setCode("");
    setName("");
    setMembers("");
    setAreaId(defaultAreaId);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    const now = Date.now();
    onSave(
      {
        id: editing?.id ?? newTeamId(),
        code: c,
        name: name.trim(),
        members: members.trim(),
        areaId,
        area: areas.find((entry) => entry.id === areaId)?.code ?? "",
        isActive: true,
        createdAt: editing?.createdAt ?? now,
        updatedAt: now,
      },
      editing ? `Tim ${c} diperbarui.` : `Tim ${c} ditambahkan.`,
    );
    reset();
  }

  const sorted = [...teams].sort((a, b) => teamLabel(a).localeCompare(teamLabel(b)));

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal modal-lg" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Tim lapangan ({teams.length})</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Kode tim menjadi referensi pada tiket. Mengubah kode tim akan memperbarui referensi tiket terkait.
        </p>

        <div className="form-grid">
          <label>
            <span>Kode tim</span>
            <input
              className="field"
              placeholder="Contoh: JK2-FO3"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <label>
            <span>Nama tim</span>
            <input
              className="field"
              placeholder="Contoh: Tim Fiber 1"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            <span>Anggota</span>
            <input
              className="field"
              placeholder="Nama anggota tim"
              value={members}
              onChange={(e) => setMembers(e.target.value)}
            />
          </label>
          <label>
            <span>Area</span>
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)} required>
              {areas.map((entry) => <option key={entry.id} value={entry.id}>{entry.code}</option>)}
            </select>
          </label>
        </div>

        <div className="modal-foot">
          {editing && (
            <button type="button" className="btn" onClick={reset}>Batal ubah</button>
          )}
          <button type="submit" className="btn primary" disabled={!code.trim()}>
            {editing ? "Simpan perubahan" : "Tambah tim"}
          </button>
        </div>

        <div className="team-list">
          {sorted.length === 0 ? (
            <div className="kpi-empty">Belum ada data tim.</div>
          ) : (
            sorted.map((t) => (
              <div key={t.id} className="team-row">
                <div className="team-row-main">
                  <b title={t.code}>{t.code}</b>
                  <small title={[t.name, t.members, t.area].filter(Boolean).join(" · ")}>
                    {[t.name, t.members, t.area].filter(Boolean).join(" · ") || "Nama/anggota belum diisi"}
                  </small>
                </div>
                <div className="team-row-actions">
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      setEditing(t);
                      setCode(t.code);
                      setName(t.name);
                      setMembers(t.members ?? "");
                      setAreaId(t.areaId || areas.find((entry) => entry.code.toLowerCase() === (t.area || "").toLowerCase())?.id || defaultAreaId);
                    }}
                  >
                    Ubah
                  </button>
                  <button type="button" className="btn sm danger" onClick={() => onDelete(t.id)}>
                    Hapus
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </form>
    </div>
  );
}


function UsersModal({
  me,
  users,
  areas,
  onClose,
  onSaved,
  onDeleted,
  onError,
  onInfo,
}: {
  me: SessionUser;
  users: UserPublic[];
  areas: Area[];
  onClose: () => void;
  onSaved: (u: UserPublic) => void;
  onDeleted: (id: string) => void;
  onError: (msg: string) => void;
  onInfo: (msg: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("PIC_AREA");
  const [areaId, setAreaId] = useState(me.areaIds[0] || areas[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<UserPublic | null>(null);
  const [accountPassword, setAccountPassword] = useState("");
  const canAll = me.role === "SUPER_ADMIN";

  async function addUser() {
    setBusy(true);
    try {
      const areaIds = role === "SUPER_ADMIN" ? [] : role === "LEADER_AREA" ? areas.map((a) => a.id) : [areaId];
      const r = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, name, password, role, areaIds }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal menambah akun");
      if (j.user) onSaved(j.user as UserPublic);
      setUsername(""); setName(""); setPassword(""); setRole("PIC_AREA");
      onInfo(`Akun ${username} berhasil ditambahkan.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gagal menambah akun");
    } finally {
      setBusy(false);
    }
  }

  async function saveAccountPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!canAll || !passwordTarget || accountPassword.length < 8) return;
    setBusy(true);
    try {
      const r = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: passwordTarget.id, password: accountPassword, active: true }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal mengaktifkan akun");
      if (j.user) onSaved(j.user as UserPublic);
      onInfo(`Password akun ${passwordTarget.username} diperbarui dan akun aktif.`);
      setPasswordTarget(null);
      setAccountPassword("");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gagal mengatur password");
    } finally {
      setBusy(false);
    }
  }

  async function deactivateUser(user: UserPublic) {
    if (!canAll || user.id === me.id) return;
    if (!confirm(`Nonaktifkan akun ${user.username}?`)) return;
    try {
      const r = await fetch("/api/users", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [user.id] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal menonaktifkan akun");
      onDeleted(user.id);
      onInfo(`Akun ${user.username} dinonaktifkan.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gagal menonaktifkan akun");
    }
  }

  const areaLabel = (u: UserPublic) => u.areaIds.length
    ? u.areaIds.map((id) => areas.find((area) => area.id === id)?.code ?? id).join(", ")
    : "Semua area";
  const userGroups = [
    { title: "PIC JAK1", items: users.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak1")).sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
    { title: "PIC JAK2", items: users.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak2")).sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
    { title: "PIC area lain / belum dipetakan", items: users.filter((u) => u.role === "PIC_AREA" && !u.areaIds.some((id) => id === "jak1" || id === "jak2")).sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
    { title: "Pengelola", items: users.filter((u) => u.role !== "PIC_AREA").sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
  ].filter((group) => group.items.length > 0);
  const pendingCount = users.filter((u) => !u.active).length;

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Kelola akun</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          {pendingCount ? `${pendingCount} akun menunggu password dan aktivasi.` : "Kelola akun serta hak akses pengguna."}
        </p>

        {canManageUsers(me.role) && (
          <details className="user-add-details">
            <summary>Tambah akun manual</summary>
            <div className="modal-form" style={{ display: "grid", gap: 10, paddingTop: 12 }}>
              <label>Nama<input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama lengkap" /></label>
              <label>Username<input className="field" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="contoh: nama.belakang" autoCapitalize="none" /></label>
              <label>Password awal<input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimal 8 karakter" /></label>
              <label>Role
                <select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  <option value="PIC_AREA">PIC Area</option>
                  {canAll && <option value="LEADER_AREA">City Leader</option>}
                  {canAll && <option value="SUPER_ADMIN">Superuser</option>}
                </select>
              </label>
              {role === "PIC_AREA" && <label>Area
                <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                  {areas.map((area) => <option key={area.id} value={area.id}>{area.code}</option>)}
                </select>
              </label>}
              <button className="btn primary" onClick={addUser} disabled={busy || !name.trim() || !username.trim() || password.length < 8 || (role === "PIC_AREA" && !areaId)}>{busy ? "Menyimpan…" : "Tambah akun"}</button>
            </div>
          </details>
        )}

        <div className="user-groups">
          {userGroups.map((group) => (
            <section key={group.title} className="user-group">
              <h4>{group.title}</h4>
              {group.items.map((u) => (
                <div key={u.id} className="user-row">
                  <div className="user-row-main">
                    <b>{u.name}</b>
                    <span>@{u.username}</span>
                    <small>{roleLabel(u.role)} · {areaLabel(u)}</small>
                  </div>
                  <span className={`user-state ${u.active ? "is-active" : "is-pending"}`}>
                    {u.active ? "Aktif" : "Pending"}
                  </span>
                  {canAll && u.id !== me.id && (
                    <div className="user-row-actions">
                      <button className="btn sm" onClick={() => { setPasswordTarget(u); setAccountPassword(""); }}>
                        {u.active ? "Reset password" : "Atur password"}
                      </button>
                      {u.active && <button className="btn sm danger" onClick={() => void deactivateUser(u)}>Nonaktifkan</button>}
                    </div>
                  )}
                  {passwordTarget?.id === u.id && (
                    <form className="user-password-form" onSubmit={saveAccountPassword}>
                      <label>Password baru<input autoComplete="new-password" className="field" type="password" value={accountPassword} onChange={(e) => setAccountPassword(e.target.value)} minLength={8} required /></label>
                      <button className="btn primary sm" disabled={busy || accountPassword.length < 8}>{busy ? "Menyimpan…" : "Simpan & aktifkan"}</button>
                      <button className="btn sm" type="button" onClick={() => setPasswordTarget(null)}>Batal</button>
                    </form>
                  )}
                </div>
              ))}
            </section>
          ))}
          {users.length === 0 && <div className="empty">Belum ada akun.</div>}
        </div>
      </div>
    </div>
  );
}

function ConfirmSignOutModal({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="alert-sheet" onClick={(e) => e.stopPropagation()}>
        <h3>Keluar dari akun?</h3>
        <p>
          Password diperlukan untuk masuk kembali. Perubahan offline di perangkat ini tetap berada
          dalam antrean dan akan disinkronkan setelah tersambung.
        </p>
        <div className="alert-actions">
          <button type="button" className="btn danger" onClick={onConfirm}>Keluar</button>
          <button type="button" className="btn primary" onClick={onClose}>Batal</button>
        </div>
      </div>
    </div>
  );
}


function MoreModal({
  alertsOn,
  theme,
  canInstall,
  canManageTeams,
  canManageUsers,
  onInstall,
  onManageTeams,
  onManageUsers,
  onToggleAlerts,
  onTheme,
  onSignOut,
  onClose,
}: {
  alertsOn: boolean;
  theme: ThemeMode;
  canInstall: boolean;
  canManageTeams: boolean;
  canManageUsers: boolean;
  onInstall: () => void;
  onManageTeams: () => void;
  onManageUsers: () => void;
  onToggleAlerts: () => void;
  onTheme: (mode: ThemeMode) => void;
  onSignOut: () => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Pengaturan</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <div className="team-list">
          {canManageTeams && (
            <div className="team-row">
              <div className="team-row-main"><b>Kelola tim</b><small>Tim lapangan sesuai area yang diizinkan</small></div>
              <button type="button" className="btn sm" onClick={onManageTeams}>Buka</button>
            </div>
          )}
          {canManageUsers && (
            <div className="team-row">
              <div className="team-row-main"><b>Kelola akun</b><small>Tambah atau atur akun pengguna</small></div>
              <button type="button" className="btn sm" onClick={onManageUsers}>Buka</button>
            </div>
          )}
          <div className="team-row">
            <div className="team-row-main">
              <b>Tema</b>
              <small>Ikuti tema perangkat atau pilih terang/gelap</small>
            </div>
            <div className="seg">
              {(["system", "light", "dark"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn ${theme === m ? "on" : ""}`}
                  onClick={() => onTheme(m)}
                >
                  {m === "system" ? "Otomatis" : m === "light" ? "Terang" : "Gelap"}
                </button>
              ))}
            </div>
          </div>
          <div className="team-row">
            <div className="team-row-main">
              <b>Pengingat SLA</b>
              <small>Bunyi dan notifikasi saat tersisa ≤1 jam, ≤30 menit, atau SLA terlewat</small>
            </div>
            <button type="button" className={`btn sm ${alertsOn ? "wa" : ""}`} onClick={onToggleAlerts}>
              {alertsOn ? "Aktif" : "Nonaktif"}
            </button>
          </div>
          {canInstall && (
            <div className="team-row">
              <div className="team-row-main">
                <b>Pasang aplikasi</b>
                <small>Tambahkan ke layar utama untuk akses cepat</small>
              </div>
              <button type="button" className="btn sm" onClick={onInstall}>Pasang</button>
            </div>
          )}
          <div className="team-row">
            <div className="team-row-main">
              <b>Keluar</b>
              <small>Password diperlukan untuk masuk kembali</small>
            </div>
            <button type="button" className="btn sm danger" onClick={onSignOut}>Keluar</button>
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn primary" onClick={onClose}>Selesai</button>
        </div>
      </div>
    </div>
  );
}
