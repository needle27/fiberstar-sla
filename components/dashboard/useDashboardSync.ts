"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Incident, Team } from "@/lib/types";
import { normalizeIncident } from "@/lib/sla";
import { normalizeTeam } from "@/lib/teams";
import {
  hasStorageUser,
  readIncidentCache,
  readQueue,
  readTeamCache,
  setStorageUserId,
  writeIncidentCache,
  writeQueue,
  writeTeamCache,
} from "./storage";

type Say = (message: string, isError?: boolean) => void;
type AdoptTeams = (incidents: Incident[], currentTeams: Team[]) => Team[];

export function useDashboardSync({
  userId,
  say,
  unauth,
  adoptTeams,
}: {
  userId: string | null;
  say: Say;
  unauth: () => void;
  adoptTeams: AdoptTeams;
}) {
  const [items, setItems] = useState<Incident[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const inflight = useRef(0);
  const flushing = useRef(false);
  const pulling = useRef(false);
  const lastSyncError = useRef("");
  const refreshAfterMutation = useRef(false);
  const lastEtag = useRef<string>("");
  const itemsRef = useRef<Incident[]>([]);
  itemsRef.current = items;

  const enqueue = useCallback((method: "POST" | "DELETE", body: unknown) => {
    const queue = readQueue();
    queue.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      method,
      body,
      ts: Date.now(),
    });
    writeQueue(queue);
    setPendingCount(queue.length);
  }, []);

  const pull = useCallback(async (): Promise<boolean> => {
    if (!userId || !hasStorageUser()) return false;
    if (inflight.current > 0 || flushing.current || pulling.current) return true;
    if (readQueue().length > 0) return false; // Do not overwrite local edits waiting to sync.

    pulling.current = true;
    let ok = false;
    try {
      const headers: HeadersInit = {};
      if (lastEtag.current) headers["If-None-Match"] = lastEtag.current;
      const response = await fetch("/api/incidents", { cache: "no-store", headers });
      if (response.status === 401) {
        unauth();
        return false;
      }
      if (response.status === 304) {
        setOnline(true);
        return true;
      }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
      const etag = response.headers.get("etag");
      if (etag) lastEtag.current = etag;

      if (inflight.current === 0 && readQueue().length === 0) {
        const incidents = (Array.isArray(payload.incidents) ? payload.incidents : []).map(normalizeIncident);
        const remoteTeams = (Array.isArray(payload.teams) ? payload.teams : []).map(normalizeTeam);
        itemsRef.current = incidents;
        setItems(incidents);
        const nextTeams = adoptTeams(incidents, remoteTeams);
        setTeams(nextTeams);
        writeTeamCache(nextTeams);
        writeIncidentCache(incidents);
      }
      setOnline(true);
      ok = true;
    } catch (error) {
      setOnline(false);
      if (itemsRef.current.length === 0) {
        say(error instanceof Error ? error.message : "Gagal memuat data", true);
      }
    } finally {
      pulling.current = false;
      setLoaded(true);
    }
    return ok;
  }, [adoptTeams, say, unauth, userId]);

  const flushQueue = useCallback(async (quiet = false): Promise<boolean> => {
    if (!userId) return false;
    if (flushing.current) return true;
    if (!readQueue().length) {
      setPendingCount(0);
      return true;
    }

    flushing.current = true;
    setSyncing(true);
    let ok = true;
    let sent = 0;
    const rejectedMessages: string[] = [];
    try {
      // Re-read each iteration so edits queued during sync are not lost.
      for (let guard = 0; guard < 200; guard++) {
        const operation = readQueue()[0];
        if (!operation) break;
        const response = await fetch("/api/incidents", {
          method: operation.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(operation.body),
        });
        if (response.status === 401) {
          unauth();
          return false;
        }
        const payload = await response.json().catch(() => ({})) as { error?: string };
        const serverMessage = typeof payload?.error === "string" && payload.error ? payload.error : "";
        const permanentlyRejected =
          response.status >= 400 && response.status < 500 && response.status !== 429;

        if (!response.ok && !permanentlyRejected) {
          // 5xx/429: keep the operation queued, but make the failure explicit.
          throw new Error(serverMessage || `Server mengembalikan HTTP ${response.status}`);
        }

        const remaining = readQueue().filter((entry) => entry.id !== operation.id);
        writeQueue(remaining);
        setPendingCount(remaining.length);
        if (permanentlyRejected) {
          // 4xx will never succeed on retry: drop it and surface the server reason.
          rejectedMessages.push(serverMessage || `Perubahan ditolak (HTTP ${response.status})`);
        } else {
          sent++;
        }
      }
      setOnline(true);
      lastSyncError.current = "";
      if (!quiet && (sent > 0 || rejectedMessages.length > 0)) {
        const parts: string[] = [];
        if (sent > 0) parts.push(`${sent} perubahan tersinkron`);
        if (rejectedMessages.length > 0) {
          const detail = rejectedMessages.slice(0, 2).join("; ");
          parts.push(`${rejectedMessages.length} perubahan ditolak: ${detail}${rejectedMessages.length > 2 ? " …" : ""}`);
        }
        say(`${parts.join(", ")}.`, rejectedMessages.length > 0);
      }
    } catch (e) {
      ok = false;
      setOnline(false);
      const message = e instanceof Error ? e.message : "Sinkronisasi gagal";
      const text = `Sinkronisasi gagal: ${message}. Perubahan tetap di antrean dan dicoba lagi.`;
      // Avoid spamming the same error every 15s, but never hide a new failure.
      if (!quiet || lastSyncError.current !== text) say(text, true);
      lastSyncError.current = text;
    } finally {
      flushing.current = false;
      setSyncing(false);
      if (readQueue().length === 0) {
        const pulled = await pull();
        ok = ok && pulled;
      }
    }
    return ok;
  }, [pull, say, unauth, userId]);

  const call = useCallback(async (method: "POST" | "DELETE", body: unknown) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setOnline(false);
      enqueue(method, body);
      say("Offline. Perubahan disimpan di perangkat ini dan akan disinkronkan saat online.");
      return;
    }

    inflight.current++;
    try {
      const response = await fetch("/api/incidents", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.status === 401) return unauth();
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        setOnline(true);
        say(payload.error ?? "Perubahan ditolak oleh server.", true);
        return;
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error ?? `Gagal menyimpan perubahan (HTTP ${response.status})`);
      }

      const payload = await response.json().catch(() => ({})) as { conflicts?: Incident[] };
      if (method === "POST" && payload.conflicts?.length) {
        setOnline(true);
        refreshAfterMutation.current = true;
        say(`${payload.conflicts.length} tiket berubah di perangkat lain. Data terbaru dimuat.`, true);
        return;
      }
      setOnline(true);
    } catch (e) {
      setOnline(false);
      enqueue(method, body);
      const message = e instanceof Error ? e.message : "Koneksi terputus";
      say(`Perubahan masuk antrean: ${message}`, true);
    } finally {
      inflight.current--;
      if (inflight.current === 0 && refreshAfterMutation.current) {
        refreshAfterMutation.current = false;
        void pull();
      }
    }
  }, [enqueue, pull, say, unauth]);

  useEffect(() => {
    if (!userId) return;
    setStorageUserId(userId);

    const cached = readIncidentCache();
    if (cached?.length) {
      itemsRef.current = cached;
      setItems(cached);
      setLoaded(true);
    }
    const cachedTeams = readTeamCache();
    const nextTeams = adoptTeams(cached ?? [], cachedTeams ?? []);
    setTeams(nextTeams);
    writeTeamCache(nextTeams);
    const queue = readQueue();
    setPendingCount(queue.length);
    if (queue.length) void flushQueue(true);
    else void pull();

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
        .then((registration) => registration.update())
        .catch(() => {});
    }
    const onOnline = () => {
      setOnline(true);
      if (readQueue().length) void flushQueue();
      else void pull();
    };
    const onOffline = () => setOnline(false);
    let visTimer: ReturnType<typeof setTimeout> | undefined;
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(visTimer);
      visTimer = setTimeout(() => {
        if (readQueue().length) void flushQueue(true);
        else void pull();
      }, 800);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    const poll = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      if (readQueue().length) void flushQueue(true);
      else void pull();
    }, 45_000);

    return () => {
      window.clearInterval(poll);
      clearTimeout(visTimer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [adoptTeams, flushQueue, pull, userId]);

  return {
    items, setItems,
    teams, setTeams,
    itemsRef,
    online,
    loaded,
    pendingCount,
    syncing,
    pull,
    flushQueue,
    call,
  };
}
