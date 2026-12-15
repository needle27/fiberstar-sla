"use client";

import { FilterBreakdown } from "@/components/dashboard/FilterBreakdown";
import { Card, CompactRow } from "@/components/dashboard/TicketViews";
import { KpiPanel, LeaderboardPanel } from "@/components/dashboard/KpiPanels";
import { ConfirmArchiveModal, EditModal, HoldModal } from "@/components/dashboard/modals/IncidentModals";
import { TeamsModal } from "@/components/dashboard/modals/TeamsModal";
import { UsersModal } from "@/components/dashboard/modals/UsersModal";
import { ConfirmSignOutModal, MoreModal } from "@/components/dashboard/modals/SettingsModal";
import { currentAlertLevel, notifyBrowser, playAlertTone } from "@/components/dashboard/alerts";
import type { AlertLevel } from "@/components/dashboard/alerts";
import {
  ALERT_KEY, THEME_KEY, VIEW_KEY, readIncidentCache, readQueue, readTeamCache,
  hasStorageUser, setStorageUserId, writeIncidentCache, writeQueue, writeTeamCache,
} from "@/components/dashboard/storage";
import type { ThemeMode, ViewMode } from "@/components/dashboard/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Area, Filter, Incident, KpiPeriod, Role, SessionUser, Sort, Team, UserPublic } from "@/lib/types";
import { canManageIncidents, canManageTeams, canManageUsers, roleLabel } from "@/lib/permissions";
import { parseAll } from "@/lib/parser";
import { SAMPLE_TEXT } from "@/lib/samples";
import { activeTeams, normalizeTeam, teamsFromTickets } from "@/lib/teams";
import {
  KPI_PERIODS,
  buildFollowUpWA,
  buildKpiRecapWA,
  buildTeamAppreciationWA,
  counts,
  filterByPeriod,
  incidentsToCsv,
  kpiAll,
  kpiByTeam,
  mergeIngest,
  normalizeIncident,
  visible,
} from "@/lib/sla";
import type { TeamKpi } from "@/lib/sla";

const PULL_MAX = 96;
const PULL_TRIGGER = 48;

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };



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
    if (!hasStorageUser()) return;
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
        writeIncidentCache(list);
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

    const cached = readIncidentCache();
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
          setStorageUserId(user.id);
          setMe(user);
          const ar = await fetch("/api/areas", { cache: "no-store" });
          const aj = await ar.json().catch(() => ({}));
          const available = Array.isArray(aj.areas) ? aj.areas as Area[] : [];
          setAreas(available);
          setSelectedAreaId(user.areaIds?.[0] || available[0]?.id || "");
          const cached = readIncidentCache();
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
    writeIncidentCache(list);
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
    writeIncidentCache(out);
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
    writeIncidentCache(nextList);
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
    writeIncidentCache(out);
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
    writeIncidentCache(out);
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
        <ConfirmArchiveModal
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
