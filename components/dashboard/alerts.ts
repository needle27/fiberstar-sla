import type { Incident } from "@/lib/types";
import { ICON_VERSION } from "@/lib/version";
import { signedRemaining } from "@/lib/sla";

export type AlertLevel = "60m" | "30m" | "over";

let alertAudioContext: AudioContext | null = null;

function getAlertAudioContext(): AudioContext | null {
  try {
    let context = alertAudioContext;
    if (!context || context.state === "closed") {
      const Context =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) return null;
      context = new Context();
      alertAudioContext = context;
    }
    if (context.state === "suspended") context.resume().catch(() => {});
    return context;
  } catch {
    return null;
  }
}

// Aktifkan audio saat touchend, sebelum menunggu respons server di iOS.
export function prepareRefreshChime() {
  const ctx = getAlertAudioContext();
  return () => {
    if (!ctx || ctx.state !== "running" || document.hidden) return;
    try {
      const now = ctx.currentTime;
      for (const [hz, delay, volume, duration] of [[760, 0, 0.065, 0.18], [1140, 0.075, 0.045, 0.31], [2290, 0.075, 0.007, 0.1]]) {
        const start = now + delay;
        const tone = ctx.createOscillator();
        const gain = ctx.createGain();
        tone.frequency.value = hz;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(volume, start + 0.009);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        tone.connect(gain).connect(ctx.destination);
        tone.start(start);
        tone.stop(start + duration);
      }
    } catch {
      // Status pembaruan tetap tampil bila audio tidak tersedia.
    }
  };
}

export function playAlertTone(kind: "confirm" | AlertLevel) {
  try {
    const context = getAlertAudioContext();
    if (!context) return;
    const frequencies =
      kind === "over" ? [880, 660, 880] :
      kind === "30m" ? [740, 880] :
      kind === "60m" ? [660] : [523, 659];
    const startAt = context.currentTime;
    frequencies.forEach((frequency, index) => {
      const start = startAt + index * 0.16;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = kind === "over" ? "triangle" : "sine";
      oscillator.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.15);
    });
  } catch {
    // Audio may be blocked by browser permissions.
  }
}

export function notifyBrowser(title: string, body: string) {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(title, { body, icon: `/icon-192.png?v=${ICON_VERSION}`, tag: title });
    }
  } catch {
    // Some browsers do not support the Notification constructor in this context.
  }
}

export function currentAlertLevel(incident: Incident, now: number): AlertLevel | null {
  if (incident.isResolved || incident.isPaused || incident.isArchived) return null;
  const remaining = signedRemaining(incident, now);
  if (remaining <= 0) return "over";
  if (remaining <= 1800) return "30m";
  if (remaining <= 3600) return "60m";
  return null;
}

const ALERT_MAX_INTERVAL_MS = 15_000;
const ALERT_MIN_INTERVAL_MS = 250;

/**
 * Hitung waktu tunggu (ms) terdekat menuju transisi ambang SLA berikutnya (3600s, 1800s, 0s)
 * dari tiket yang masih berjalan, dengan fallback maksimum 15 detik.
 */
export function msUntilNextAlert(incidents: Incident[], now: number): number {
  let minMs = ALERT_MAX_INTERVAL_MS;
  for (const incident of incidents) {
    if (incident.isResolved || incident.isPaused || incident.isArchived) continue;
    const remaining = signedRemaining(incident, now);
    let deltaSec = Infinity;
    if (remaining > 3600) deltaSec = remaining - 3600;
    else if (remaining > 1800) deltaSec = remaining - 1800;
    else if (remaining > 0) deltaSec = remaining;
    if (Number.isFinite(deltaSec)) {
      const targetMs = Math.ceil(deltaSec * 1000) + 100;
      if (targetMs < minMs) minMs = targetMs;
    }
  }
  return Math.max(ALERT_MIN_INTERVAL_MS, Math.min(ALERT_MAX_INTERVAL_MS, minMs));
}
