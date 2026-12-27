"use client";

import { useSyncExternalStore } from "react";

// Shared one-second ticker: only active/running tickets subscribe to countdown updates.
let liveNow = Date.now();
const tickSubscribers = new Set<() => void>();
let tickTimer: ReturnType<typeof setInterval> | undefined;

function subscribeTick(callback: () => void) {
  liveNow = Date.now();
  tickSubscribers.add(callback);
  if (tickTimer === undefined) {
    tickTimer = setInterval(() => {
      liveNow = Date.now();
      tickSubscribers.forEach((subscriber) => subscriber());
    }, 1000);
  }
  return () => {
    tickSubscribers.delete(callback);
    if (tickSubscribers.size === 0 && tickTimer !== undefined) {
      clearInterval(tickTimer);
      tickTimer = undefined;
    }
  };
}

const noopSubscribe = () => () => {};
const getLiveNow = () => liveNow;

/**
 * Mengembalikan timestamp live yang diperbarui tiap 1 detik saat `enabled` bernilai true.
 * Saat `enabled === false` (tiket Done/Hold/Arsip), tidak mendaftarkan subscriber ke ticker.
 */
export function useLiveNow(enabled = true): number {
  return useSyncExternalStore(enabled ? subscribeTick : noopSubscribe, getLiveNow, getLiveNow);
}
