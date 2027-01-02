"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import type { PointerEventHandler, ReactEventHandler, ReactNode } from "react";

/** Durasi animasi keluar tunggal untuk semua modal, drawer, dan overlay. */
export const DIALOG_EXIT_MS = 220;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Nilai `open` yang diwariskan ke `useDialog` oleh DialogPresence / ModalPresence. */
const PresenceContext = createContext<boolean | null>(null);

/**
 * Menjaga elemen tetap ter-mount selama `ms` setelah `active` berubah false
 * supaya animasi keluar sempat berjalan sebelum React melepas DOM-nya.
 * Perubahan state saat render memastikan komponen anak menerima `open=false`
 * pada commit yang sama (tidak ada jeda satu frame yang memutus transisi).
 */
export function usePresence(active: boolean, ms = DIALOG_EXIT_MS) {
  const [state, setState] = useState({ mounted: active, active });
  if (active !== state.active) setState({ mounted: true, active });

  useEffect(() => {
    if (active) return;
    const finish = () => setState((s) => (s.active ? s : { mounted: false, active }));
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    const timer = window.setTimeout(finish, ms);
    return () => window.clearTimeout(timer);
  }, [active, ms]);

  return { mounted: state.mounted, active };
}

/** Bungkus overlay non-dialog (panel, popover, toast) agar keluar halus. */
export function DialogPresence({ when, children }: { when: boolean; children: ReactNode }) {
  const { mounted, active } = usePresence(when);
  return mounted ? <PresenceContext.Provider value={active}>{children}</PresenceContext.Provider> : null;
}

/**
 * Bungkus modal yang di-mount kondisional dari sebuah nilai (mis. `o.holdTarget`).
 * Menyimpan snapshot nilai terakhir selama animasi keluar dan menyediakan
 * `open` ke `useDialog`, sehingga tidak ada komponen yang menerima `null`.
 */
export function ModalPresence<T>({
  value,
  children,
}: {
  value: T | null | undefined;
  children: (value: T) => ReactNode;
}) {
  const { mounted, active } = usePresence(value != null);
  const last = useRef<T | null>(null);
  if (value != null) last.current = value;
  if (!mounted || last.current == null) return null;
  return <PresenceContext.Provider value={active}>{children(last.current)}</PresenceContext.Provider>;
}

export type UseDialogOptions = {
  open?: boolean;
  /**
   * Jika true, klik luar backdrop menutup dialog hanya bila `pointerdown` DAN `pointerup`
   * keduanya terjadi di luar kotak `<dialog>` (aman dari drag seleksi teks keluar modal).
   * Form isian seperti DoneModal/EditModal menyetel `false` agar hanya ditutup via Batal/Esc.
   */
  lightDismiss?: boolean;
};

/**
 * Mengelola elemen native `<dialog>` lewat `showModal()`:
 * top-layer, backdrop, focus-trap, Escape (`cancel`), dan pengembalian fokus ditangani browser.
 * Penutupan memakai fase `.is-closing` sebelum `close()` agar animasi keluar berjalan.
 */
export function useDialog(onClose: () => void, options: boolean | UseDialogOptions = true) {
  const opts: UseDialogOptions = typeof options === "boolean" ? { open: options } : options;
  const contextOpen = useContext(PresenceContext);
  const open = opts.open ?? contextOpen ?? true;
  const lightDismiss = opts.lightDismiss ?? true;

  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const downOutsideRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const restoreFocus = () => {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous && previous.isConnected && !dialog.contains(previous)) previous.focus();
    };

    const hasOtherOpenDialog = () =>
      Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]"))
        .some((d) => d !== dialog && !d.classList.contains("is-closing"));

    if (open) {
      // Bila modal baru langsung mengambil alih (mis. Detail -> Edit), tutup dialog
      // yang masih dalam animasi keluar agar backdrop tidak menumpuk.
      document.querySelectorAll<HTMLDialogElement>("dialog.modal-dialog.is-closing").forEach((other) => {
        if (other !== dialog) {
          other.classList.remove("is-closing");
          if (other.open) other.close();
        }
      });
      if (!dialog.open) {
        previousFocusRef.current = document.activeElement as HTMLElement | null;
        dialog.showModal();
        const initial = dialog.querySelector<HTMLElement>("[data-modal-initial-focus]");
        if (initial) initial.focus();
      }
      return;
    }

    if (!dialog.open) return;
    // Reduced motion atau perpindahan ke modal lain: tutup seketika tanpa animasi
    // dan tanpa mengembalikan fokus ke elemen yang sudah tidak relevan.
    if (prefersReducedMotion() || hasOtherOpenDialog()) {
      dialog.classList.remove("is-closing");
      dialog.close();
      return;
    }
    dialog.classList.add("is-closing");
    const timer = window.setTimeout(() => {
      dialog.classList.remove("is-closing");
      // Modal lain bisa menutup dialog ini lebih dulu (handoff Detail -> Edit);
      // jangan kembalikan fokus bila dialog sudah tidak aktif.
      if (dialog.open) {
        dialog.close();
        restoreFocus();
      }
    }, DIALOG_EXIT_MS);
    return () => {
      window.clearTimeout(timer);
      if (dialog.open) dialog.classList.remove("is-closing");
    };
  }, [open]);

  // Pengaman bila komponen di-unmount sebelum animasi keluar selesai (mis. pindah halaman).
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) {
        dialog.classList.remove("is-closing");
        dialog.close();
      }
    };
  }, []);

  const isOutside = (dialog: HTMLDialogElement, clientX: number, clientY: number) => {
    const rect = dialog.getBoundingClientRect();
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  };

  const onPointerDown: PointerEventHandler<HTMLDialogElement> = (e) => {
    const dialog = ref.current;
    if (!lightDismiss || !dialog || e.target !== dialog) {
      downOutsideRef.current = false;
      return;
    }
    downOutsideRef.current = isOutside(dialog, e.clientX, e.clientY);
  };

  const onPointerUp: PointerEventHandler<HTMLDialogElement> = (e) => {
    const dialog = ref.current;
    const startedOutside = downOutsideRef.current;
    downOutsideRef.current = false;
    if (!lightDismiss || !startedOutside || !dialog || e.target !== dialog) return;
    if (isOutside(dialog, e.clientX, e.clientY)) {
      closeRef.current();
    }
  };

  const onCancel: ReactEventHandler<HTMLDialogElement> = (e) => {
    e.preventDefault();
    closeRef.current();
  };

  return {
    ref,
    titleId,
    dialogProps: {
      ref,
      "aria-labelledby": titleId,
      onCancel,
      onPointerDown,
      onPointerUp,
    },
  };
}
