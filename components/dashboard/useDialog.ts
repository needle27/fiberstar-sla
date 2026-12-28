"use client";

import { useEffect, useId, useRef } from "react";
import type { PointerEventHandler, ReactEventHandler } from "react";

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
 */
export function useDialog(onClose: () => void, options: boolean | UseDialogOptions = true) {
  const opts: UseDialogOptions = typeof options === "boolean" ? { open: options } : options;
  const open = opts.open ?? true;
  const lightDismiss = opts.lightDismiss ?? true;

  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const downOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open) {
      const previous = document.activeElement as HTMLElement | null;
      if (!dialog.open) {
        dialog.showModal();
        const initial = dialog.querySelector<HTMLElement>("[data-modal-initial-focus]");
        if (initial) initial.focus();
      }
      return () => {
        if (dialog.open) dialog.close();
        if (previous && previous.isConnected && !dialog.contains(previous)) {
          previous.focus();
        }
      };
    }

    if (dialog.open) dialog.close();
  }, [open]);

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
