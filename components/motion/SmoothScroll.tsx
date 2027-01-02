"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

const SECTION_SELECTOR = ".content .page > *, .content .page section, .content .page article";
// Kartu `.tj-card` sudah punya animasi masuk CSS, jadi tidak ikut dianimasikan ulang.
const SKIP_SELECTOR = ".tj-card, dialog, .overlay, .toast, .ptr";
// Area gulir internal dan dialog tetap memakai scroll native agar tidak dibajak Lenis.
const LENIS_PREVENT_SELECTOR = "dialog[open], .overlay, [data-lenis-prevent], .tele-scroll, .filter-bar, .tj-team-ticket-list";
const FADE_UP_SECONDS = 0.6;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    if (reducedMotion()) return;
    gsap.registerPlugin(ScrollTrigger);

    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      autoRaf: false,
      prevent: (node) => Boolean(node.closest(LENIS_PREVENT_SELECTOR)),
    });
    const onScroll = () => ScrollTrigger.update();
    lenis.on("scroll", onScroll);
    const raf = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(raf);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy();
    };
  }, []);

  useEffect(() => {
    if (reducedMotion()) return;
    gsap.registerPlugin(ScrollTrigger);

    const seen = new WeakSet<Element>();
    let pending: ReturnType<typeof setTimeout> | undefined;

    const animateSections = () => {
      const content = document.querySelector<HTMLElement>("main.content");
      if (!content) return;
      const candidates = Array.from(content.querySelectorAll<HTMLElement>(SECTION_SELECTOR));
      let started = false;
      for (const el of candidates) {
        if (seen.has(el)) continue;
        if (el.matches(SKIP_SELECTOR) || el.closest(SKIP_SELECTOR)) continue;
        // Hanya blok teratas: elemen yang dibungkus blok lain ikut bergerak bersama induknya.
        if (candidates.some((other) => other !== el && other.contains(el))) continue;
        seen.add(el);
        gsap.fromTo(
          el,
          { y: 24, autoAlpha: 0 },
          {
            y: 0,
            autoAlpha: 1,
            duration: FADE_UP_SECONDS,
            ease: "power2.out",
            overwrite: "auto",
            scrollTrigger: { trigger: el, start: "top 88%", once: true },
          },
        );
        started = true;
      }
      if (started) ScrollTrigger.refresh();
    };

    const schedule = () => {
      clearTimeout(pending);
      pending = setTimeout(animateSections, 80);
    };

    schedule();
    const content = document.querySelector<HTMLElement>("main.content");
    const observer = new MutationObserver(schedule);
    if (content) observer.observe(content, { childList: true, subtree: true });

    return () => {
      clearTimeout(pending);
      observer.disconnect();
      ScrollTrigger.getAll().forEach((trigger) => trigger.kill());
    };
  }, [pathname]);

  return null;
}
