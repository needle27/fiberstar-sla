"use client";

import { useSyncExternalStore } from "react";

// Shared one-second ticker: only the ticket cards subscribe to countdown updates.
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

const getLiveNow = () => liveNow;
export const useLiveNow = () => useSyncExternalStore(subscribeTick, getLiveNow, getLiveNow);
