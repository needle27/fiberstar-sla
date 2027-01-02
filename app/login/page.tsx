"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ICON_VERSION } from "@/lib/version";
import { BrandLoader } from "@/components/dashboard/ui";
import { usePresence } from "@/components/dashboard/useDialog";
import { apiFetch } from "@/lib/client-api";
import { PW_CHANGED_KEY, readSessionPref, removeSessionPref } from "@/components/dashboard/storage";
import "./login.css";

/* ---------- Fiber optic inner-city field (canvas) ---------- */

function FiberField({ pointer, paused }: { pointer: React.RefObject<{ x: number; y: number }>; paused: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    type Node = { x: number; y: number; phase: number; tint: number };
    type Edge = { a: number; b: number };
    type Packet = { edge: number; t: number; speed: number };

    let nodes: Node[] = [];
    let edges: Edge[] = [];
    let packets: Packet[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let lastTime = 0;
    let nextSpawn = 0;
    let shiftX = 0;
    let shiftY = 0;

    const layout = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
    };

    const build = () => {
      const cols = Math.max(3, Math.round(width / 210) + 1);
      const rows = Math.max(3, Math.round(height / 190) + 1);
      const gapX = width / (cols - 1);
      const gapY = height / (rows - 1);
      nodes = [];
      edges = [];
      packets = [];

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          nodes.push({
            x: c * gapX + (Math.random() - 0.5) * gapX * 0.32,
            y: r * gapY + (Math.random() - 0.5) * gapY * 0.32,
            phase: Math.random() * Math.PI * 2,
            tint: Math.random(),
          });
        }
      }

      const at = (r: number, c: number) => r * cols + c;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          if (c < cols - 1) edges.push({ a: at(r, c), b: at(r, c + 1) });
          if (r < rows - 1) edges.push({ a: at(r, c), b: at(r + 1, c) });
          if (r < rows - 1 && c < cols - 1 && (r + c) % 2 === 0) edges.push({ a: at(r, c), b: at(r + 1, c + 1) });
          if (r > 0 && c < cols - 1 && (r + c) % 3 === 0) edges.push({ a: at(r, c), b: at(r - 1, c + 1) });
        }
      }
    };

    const paint = (time: number, dt: number) => {
      ctx.clearRect(0, 0, width, height);
      const lightTheme = document.documentElement.dataset.theme === "light";
      const fiber = lightTheme ? "194,65,12" : "243,112,33";
      const fiberHead = lightTheme ? "255,224,204" : "255,222,184";

      const targetX = pointer.current.x * -22;
      const targetY = pointer.current.y * -18;
      shiftX += (targetX - shiftX) * 0.06;
      shiftY += (targetY - shiftY) * 0.06;
      canvas.style.transform = `translate3d(${shiftX.toFixed(2)}px, ${shiftY.toFixed(2)}px, 0) scale(1.05)`;

      ctx.lineWidth = 1;
      for (const edge of edges) {
        const a = nodes[edge.a];
        const b = nodes[edge.b];
        if (!a || !b) continue;
        ctx.strokeStyle = lightTheme ? "rgba(194,65,12,0.14)" : "rgba(243,112,33,0.11)";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      for (const node of nodes) {
        const pulse = 0.5 + 0.5 * Math.sin(time / 1500 + node.phase);
        let rgb = lightTheme ? "63,55,47" : "255,255,255";
        if (node.tint > 0.945) rgb = "132,204,22";
        else if (node.tint > 0.885) rgb = "0,180,216";
        else if (node.tint < 0.42) rgb = fiber;

        const halo = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, 17);
        halo.addColorStop(0, `rgba(${rgb},${0.1 + pulse * 0.1})`);
        halo.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(node.x, node.y, 17, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${rgb},${0.2 + pulse * 0.4})`;
        ctx.beginPath();
        ctx.arc(node.x, node.y, 1.5 + pulse * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }

      if (time > nextSpawn && edges.length) {
        nextSpawn = time + 380 + Math.random() * 620;
        packets.push({
          edge: Math.floor(Math.random() * edges.length),
          t: 0,
          speed: 0.00055 + Math.random() * 0.0007,
        });
      }

      packets = packets.filter((packet) => packet.t < 1);
      for (const packet of packets) {
        packet.t += packet.speed * dt;
        const edge = edges[packet.edge];
        if (!edge) continue;
        const a = nodes[edge.a];
        const b = nodes[edge.b];
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const span = Math.hypot(dx, dy) || 1;
        const ux = dx / span;
        const uy = dy / span;
        const x = a.x + dx * packet.t;
        const y = a.y + dy * packet.t;
        const tail = 54;

        const trail = ctx.createLinearGradient(x - ux * tail, y - uy * tail, x, y);
        trail.addColorStop(0, `rgba(${fiber},0)`);
        trail.addColorStop(0.6, `rgba(${fiber},0.32)`);
        trail.addColorStop(1, `rgba(${fiberHead},0.95)`);
        ctx.strokeStyle = trail;
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x - ux * tail, y - uy * tail);
        ctx.lineTo(x, y);
        ctx.stroke();

        const head = ctx.createRadialGradient(x, y, 0, x, y, 10);
        head.addColorStop(0, `rgba(${fiberHead},0.85)`);
        head.addColorStop(1, `rgba(${fiber},0)`);
        ctx.fillStyle = head;
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let needsLayout = false;
    const loop = (time: number) => {
      if (!pausedRef.current) {
        if (needsLayout) {
          needsLayout = false;
          layout();
        }
        const dt = lastTime ? Math.min(48, time - lastTime) : 16;
        lastTime = time;
        paint(time, dt);
      }
      frame = window.requestAnimationFrame(loop);
    };

    const start = () => {
      if (reduced || frame) return;
      lastTime = 0;
      frame = window.requestAnimationFrame(loop);
    };
    const stop = () => {
      if (!frame) return;
      window.cancelAnimationFrame(frame);
      frame = 0;
    };

    layout();
    if (reduced) paint(0, 0);
    else start();

    const onResize = () => {
      if (pausedRef.current) {
        needsLayout = true;
        return;
      }
      layout();
      if (reduced) paint(0, 0);
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pointer]);

  return (
    <div className="fo-network" aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}

/* ---------- Login form ---------- */

function PasswordInput(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <span className="fo-password">
      <input {...props} type={show ? "text" : "password"} autoCorrect="off" autoCapitalize="none" spellCheck={false} />
      <button
        type="button"
        className="fo-password-toggle"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Sembunyikan password" : "Tampilkan password"}
        aria-pressed={show}
      >
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {show && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </span>
  );
}

function BrandGlyph({ size = 28 }: { size?: number }) {
  return (
    <span className="fo-glyph" style={{ width: size, height: size }} aria-hidden="true">
      <img src={`/IMG_5545.jpeg?v=${ICON_VERSION}`} alt="" draggable={false} />
    </span>
  );
}

function LoginForm() {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [entering, setEntering] = useState(false);
  const [mustChange, setMustChange] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const loginModal = usePresence(loginOpen, 200);
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const router = useRouter();
  const search = useSearchParams();
  const modalRef = useRef<HTMLElement | null>(null);
  const loginTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mustChangeRef = useRef(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const pointer = useRef({ x: 0, y: 0 });

  useEffect(() => {
    mustChangeRef.current = mustChange;
  }, [mustChange]);

  useEffect(() => {
    if (readSessionPref(PW_CHANGED_KEY) === "1") {
      removeSessionPref(PW_CHANGED_KEY);
      setNotice("Password berhasil diganti. Silakan masuk dengan password baru.");
      setLoginOpen(true);
    } else if (search.get("force") === "1") {
      setNotice("Akun ini wajib mengganti password. Masuk dengan password saat ini untuk melanjutkan.");
      setLoginOpen(true);
    }
  }, [search]);

  // The page is fixed to one screen; nothing may scroll behind it.
  useEffect(() => {
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
    };
  }, []);

  useEffect(() => {
    if (!loginOpen) return;
    const focusTimer = window.setTimeout(() => {
      modalRef.current?.querySelector<HTMLElement>("[data-modal-initial-focus]")?.focus();
    }, 40);
    const onKeyDown = (event: KeyboardEvent) => {
      const modal = modalRef.current;
      if (!modal) return;
      if (event.key === "Escape" && !mustChangeRef.current) {
        setLoginOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => loginTriggerRef.current?.focus());
    };
  }, [loginOpen]);

  /** Sheen + micro-tilt follow the pointer; the fiber layer drifts the other way. */
  function trackPointer(event: React.PointerEvent<HTMLDivElement>) {
    // Jangan ganggu input saat modal login terbuka atau pada perangkat sentuh.
    if (loginOpen || event.pointerType !== "mouse") return;
    pointer.current = {
      x: (event.clientX / window.innerWidth) * 2 - 1,
      y: (event.clientY / window.innerHeight) * 2 - 1,
    };
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    card.style.setProperty("--mx", `${(px * 100).toFixed(2)}%`);
    card.style.setProperty("--my", `${(py * 100).toFixed(2)}%`);
    card.style.setProperty("--rx", `${((0.5 - py) * 2.4).toFixed(2)}deg`);
    card.style.setProperty("--ry", `${((px - 0.5) * 2.4).toFixed(2)}deg`);
  }

  function resetPointer() {
    pointer.current = { x: 0, y: 0 };
    const card = cardRef.current;
    if (!card) return;
    card.style.setProperty("--mx", "50%");
    card.style.setProperty("--my", "14%");
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setNotice("");
    const { ok, data, error } = await apiFetch<{ mustSetPassword?: boolean }>("/api/login", {
      method: "POST",
      json: { username: username.trim(), password: pw },
    }, "Login gagal.");
    if (!ok) {
      setBusy(false);
      setErr(error ?? "Login gagal. Coba lagi.");
      return;
    }
    if (data.mustSetPassword) {
      setBusy(false);
      setMustChange(true);
      setNotice("Login pertama berhasil. Buat password baru untuk melanjutkan.");
      if (!window.matchMedia("(pointer: coarse)").matches) {
        window.requestAnimationFrame(() => modalRef.current?.querySelector<HTMLElement>("[data-modal-initial-focus]")?.focus());
      }
      return;
    }
    // Tampilkan loader penuh segera agar transisi ke dashboard tidak terasa "stuck".
    setEntering(true);
    router.replace("/");
    router.refresh();
  }

  async function submitChange(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (newPw.length < 8) { setErr("Password baru minimal 8 karakter."); return; }
    if (newPw !== confirmPw) { setErr("Konfirmasi password tidak sama."); return; }
    if (newPw === pw) { setErr("Password baru harus berbeda dari password saat ini."); return; }
    setBusy(true);
    const { ok, error } = await apiFetch("/api/me/password", {
      method: "POST",
      json: { currentPassword: pw, newPassword: newPw },
    }, "Password gagal diubah.");
    setBusy(false);
    if (!ok) {
      setErr(error ?? "Password gagal diganti. Coba lagi.");
      return;
    }
    setMustChange(false);
    setPw("");
    setNewPw("");
    setConfirmPw("");
    setNotice("Password berhasil diganti. Silakan masuk dengan password baru.");
  }

  function closeLogin() {
    if (mustChange) return;
    setLoginOpen(false);
  }

  function openLogin() {
    setErr("");
    setLoginOpen(true);
  }

  return (
    <div className="fo-page" onPointerMove={trackPointer} onPointerLeave={resetPointer}>
      {entering && (
        <div className="boot-overlay" style={{ zIndex: 130 }}>
          <BrandLoader overlay label="Menyiapkan dashboard" sublabel="Mohon tunggu sebentar…" />
        </div>
      )}
      <FiberField pointer={pointer} paused={loginOpen} />
      <div className="fo-ambient" aria-hidden="true" />
      <div className="fo-veil" aria-hidden="true" />

      <header className="fo-top">
        <BrandGlyph size={22} />
        <span className="fo-top-name">TRIDENT JKT · Jakarta Raya</span>
      </header>

      <main className="fo-stage">
        <div className="fo-card" ref={cardRef}>
          <div className="fo-card-glass" aria-hidden="true" />

          <p className="fo-badge">
            <span className="fo-badge-dot" aria-hidden="true" />
            TRIDENT JKT
          </p>

          <h1 className="fo-title">
            <span>Field Operation</span>
            <span>JAKARTA RAYA.</span>
          </h1>

          <p className="fo-moto">DO BETTER.</p>
          <p className="fo-slogan">BEAT THE CLOCK. OWN THE SLA.</p>
          <p className="fo-tagline">TRACK TROUBLESHOOTING PROGRESS &amp; SLA PERFORMANCE</p>

          <div className="fo-metrics">
            <div className="fo-metric">
              <span className="fo-metric-label">SLA</span>
              <span className="fo-metric-value">6 <small>jam</small></span>
            </div>
            <div className="fo-metric">
              <span className="fo-metric-label">KPI</span>
              <span className="fo-metric-value">95<small>%</small></span>
            </div>
          </div>

          <button
            ref={loginTriggerRef}
            type="button"
            className="fo-cta"
            aria-haspopup="dialog"
            aria-controls="login-dialog"
            onClick={openLogin}
          >
            Masuk
          </button>
        </div>
      </main>

      <footer className="fo-foot">
        Akun dikelola Superuser. Ganti password saat login pertama.
      </footer>

      {loginModal.mounted && (
        <div
          className={`fo-scrim${loginModal.active ? "" : " is-closing"}`}
          role="presentation"
          onClick={(event) => { if (event.target === event.currentTarget) closeLogin(); }}
        >
          <section
            className="fo-modal"
            id="login-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="login-dialog-title"
            aria-describedby="login-dialog-description"
            ref={modalRef}
          >
            {!mustChange && (
              <button type="button" className="fo-modal-close" onClick={closeLogin} aria-label="Tutup form login">
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
              </button>
            )}

            <div className="fo-modal-head">
              <BrandGlyph size={24} />
              <span>TRIDENT JKT · Jakarta Raya</span>
            </div>
            <h2 id="login-dialog-title">{mustChange ? "Ganti password" : "Masuk"}</h2>
            <p id="login-dialog-description">
              {mustChange
                ? "Buat password baru minimal 8 karakter. Password lama tidak berlaku setelah disimpan."
                : "Masukkan username dan password akun Anda."}
            </p>

            <form className="fo-form" onSubmit={mustChange ? submitChange : submit}>
              {!mustChange ? (
                <>
                  <label className="fo-field">
                    <span>Username</span>
                    <input className="fo-input" type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoComplete="username" autoCorrect="off" spellCheck={false} enterKeyHint="next" placeholder="Masukkan username" required data-modal-initial-focus />
                  </label>
                  <label className="fo-field">
                    <span>Password</span>
                    <PasswordInput className="fo-input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" placeholder="Masukkan password" required />
                  </label>
                </>
              ) : (
                <>
                  <label className="fo-field">
                    <span>Password baru</span>
                    <PasswordInput className="fo-input" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" placeholder="Minimal 8 karakter" minLength={8} required data-modal-initial-focus />
                  </label>
                  <label className="fo-field">
                    <span>Konfirmasi password baru</span>
                    <PasswordInput className="fo-input" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" placeholder="Ketik ulang password baru" minLength={8} required />
                  </label>
                </>
              )}

              {notice && <p className="fo-message notice" role="status">{notice}</p>}
              {err && <p className="fo-message error" role="alert">{err}</p>}

              <button className="fo-cta" type="submit" disabled={busy || (!mustChange && (!pw || !username.trim())) || (mustChange && (newPw.length < 8 || confirmPw.length < 8))}>
                {busy ? (mustChange ? "Menyimpan password…" : "Memverifikasi akses…") : mustChange ? "Simpan password" : "Masuk"}
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

export default function Login() {
  return (
    <Suspense fallback={<main className="fo-page" />}>
      <LoginForm />
    </Suspense>
  );
}
