"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import "./login.css";

function PasswordInput(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <span className="portal-password">
      <input {...props} type={show ? "text" : "password"} />
      <button
        type="button"
        className="portal-password-toggle"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Sembunyikan password" : "Lihat password"}
        aria-pressed={show}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {show && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </span>
  );
}

function BrandMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`landing-mark${small ? " small" : ""}`} aria-hidden="true">
      <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 7v22M8 11v5a5 5 0 0 0 5 5h10a5 5 0 0 0 5-5v-5" />
        <path d="m18 7-2.3 2.7M18 7l2.3 2.7M8 11l-1.5 2M8 11l1.5 2M28 11l-1.5 2M28 11l1.5 2" />
      </svg>
    </span>
  );
}

function LoginForm() {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mustChange, setMustChange] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const router = useRouter();
  const search = useSearchParams();
  const modalRef = useRef<HTMLElement | null>(null);
  const loginTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mustChangeRef = useRef(false);

  useEffect(() => {
    mustChangeRef.current = mustChange;
  }, [mustChange]);

  useEffect(() => {
    if (sessionStorage.getItem("fs_pw_changed") === "1") {
      sessionStorage.removeItem("fs_pw_changed");
      setNotice("Password berhasil diubah. Masuk dengan password baru Anda.");
      setLoginOpen(true);
    } else if (search.get("force") === "1") {
      setNotice("Akun Anda wajib ganti password sebelum melanjutkan. Masuk dengan password saat ini, lalu buat password baru.");
      setLoginOpen(true);
    }
  }, [search]);

  useEffect(() => {
    if (!loginOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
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
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      window.requestAnimationFrame(() => loginTriggerRef.current?.focus());
    };
  }, [loginOpen]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setNotice("");
    const r = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password: pw }),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string; mustSetPassword?: boolean };
    setBusy(false);
    if (!r.ok) {
      setErr(j.error ?? "Login gagal.");
      return;
    }
    if (j.mustSetPassword) {
      setMustChange(true);
      setNotice("Ini login pertama Anda. Buat password baru untuk melanjutkan.");
      window.requestAnimationFrame(() => modalRef.current?.querySelector<HTMLElement>("[data-modal-initial-focus]")?.focus());
      return;
    }
    router.replace("/");
    router.refresh();
  }

  async function submitChange(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (newPw.length < 8) { setErr("Password baru harus berisi minimal 8 karakter."); return; }
    if (newPw !== confirmPw) { setErr("Konfirmasi password baru tidak cocok."); return; }
    if (newPw === pw) { setErr("Password baru harus berbeda dari password saat ini."); return; }
    setBusy(true);
    const r = await fetch("/api/me/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: pw, newPassword: newPw }),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r.ok) {
      setErr(j.error ?? "Password gagal diubah.");
      return;
    }
    setMustChange(false);
    setPw("");
    setNewPw("");
    setConfirmPw("");
    setNotice("Password berhasil diubah. Masuk dengan password baru Anda.");
  }

  function closeLogin() {
    if (mustChange) return;
    setLoginOpen(false);
  }

  return (
    <div className="trident-landing">
      <div className="landing-grain" aria-hidden="true" />
      <header className="landing-header">
        <a className="landing-brand" href="/login" aria-label="TRIDENT JKT, halaman utama">
          <BrandMark />
          <span className="landing-brand-name">TRIDENT <b>JKT</b></span>
        </a>
        <span className="landing-header-caption">FIBER NETWORK OPERATIONS</span>
        <span className="landing-secure"><i /> Akses terenkripsi</span>
        <button
          ref={loginTriggerRef}
          type="button"
          className="landing-login-trigger"
          aria-haspopup="dialog"
          aria-controls="login-dialog"
          onClick={() => { setErr(""); setLoginOpen(true); }}
        >
          Login
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 10h12M10 4.5l5.5 5.5-5.5 5.5" /></svg>
        </button>
      </header>

      <main className="landing-main">
        <section className="landing-story" aria-labelledby="landing-title">
          <div className="landing-kicker"><span className="landing-kicker-line" /> RUANG KENDALI JARINGAN</div>
          <h1 id="landing-title">Jaringan Jakarta,<br /><span>selalu terjaga.</span></h1>
          <p className="landing-intro">Satu ruang kendali untuk memantau SLA, mengurai gangguan, dan menyelaraskan tim lapangan—sampai layanan kembali pulih.</p>

          <div className="fiber-visual" aria-label="Ilustrasi koneksi jaringan fiber yang menghubungkan area operasi">
            <div className="fiber-visual-top"><span>JARINGAN TERHUBUNG</span><span><i /> OPERASI AKTIF</span></div>
            <svg className="fiber-map" viewBox="0 0 720 210" fill="none" role="img" aria-labelledby="fiber-title">
              <title id="fiber-title">Jalur fiber menghubungkan pusat kendali dengan beberapa titik jaringan</title>
              <defs>
                <linearGradient id="fiber-flow" x1="54" y1="136" x2="670" y2="58" gradientUnits="userSpaceOnUse">
                  <stop stopColor="var(--brand)" stopOpacity=".12" />
                  <stop offset=".52" stopColor="var(--brand)" stopOpacity=".62" />
                  <stop offset="1" stopColor="var(--brand)" stopOpacity=".9" />
                </linearGradient>
                <radialGradient id="node-glow">
                  <stop stopColor="var(--brand)" stopOpacity=".68" />
                  <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
                </radialGradient>
              </defs>
              <path className="fiber-route faint" d="M44 151 150 112 246 132 349 75 452 101 562 48 677 67" />
              <path className="fiber-route faint route-two" d="m150 112 7-70 88 90m104-57 21 93 82-67m110-53 19 103 106-84" />
              <path className="fiber-route route-main" d="M44 151 150 112 246 132 349 75 452 101 562 48 677 67" />
              <path className="fiber-route route-pulse" d="M44 151 150 112 246 132 349 75 452 101 562 48 677 67" />
              {[[44,151], [150,112], [157,42], [246,132], [349,75], [370,168], [452,101], [562,48], [581,151], [677,67]].map(([cx, cy], index) => (
                <g key={`${cx}-${cy}`} className={`fiber-node node-${index}`}>
                  <circle cx={cx} cy={cy} r="21" fill="url(#node-glow)" />
                  <circle cx={cx} cy={cy} r={index === 0 || index === 6 ? "4" : "2.5"} fill={index === 0 || index === 6 ? "var(--brand)" : "var(--ok)"} />
                  <circle cx={cx} cy={cy} r="7" stroke="var(--ok)" strokeOpacity=".3" />
                </g>
              ))}
              <text x="28" y="188">PUSAT KENDALI</text>
              <text x="415" y="137">JAKARTA</text>
              <text x="614" y="99">AREA</text>
            </svg>
            <div className="fiber-visual-bottom"><span>Koordinasi lebih jernih.</span><span>Respons lebih terukur.</span></div>
          </div>

          <div className="landing-capabilities" aria-label="Fitur utama">
            <div><span className="capability-icon">01</span><span><b>Pantau SLA</b><small>Waktu dan status tiket</small></span></div>
            <div><span className="capability-icon">02</span><span><b>Satukan tim</b><small>Progres dalam satu alur</small></span></div>
            <div><span className="capability-icon">03</span><span><b>Jaga kontinuitas</b><small>Dari laporan hingga pulih</small></span></div>
          </div>
        </section>
      </main>

      {loginOpen && (
        <div
          className="login-modal-backdrop"
          role="presentation"
          onClick={(event) => { if (event.target === event.currentTarget) closeLogin(); }}
        >
          <section className="login-modal" id="login-dialog" role="dialog" aria-modal="true" aria-labelledby="login-dialog-title" aria-describedby="login-dialog-description" ref={modalRef}>
            {!mustChange && (
              <button type="button" className="login-modal-close" onClick={closeLogin} aria-label="Tutup login" data-modal-initial-focus>
                <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
              </button>
            )}
            <div className="access-card">
              <div className="access-card-top"><BrandMark small /><span>TRIDENT JKT <i>•</i> SECURE PORTAL</span></div>
              <div className="access-heading">
                <span className="access-overline">{mustChange ? "KEAMANAN AKUN" : "SELAMAT DATANG KEMBALI"}</span>
                <h2 id="login-dialog-title">{mustChange ? "Perbarui akses Anda" : "Masuk ke ruang kendali"}</h2>
                <p id="login-dialog-description">{mustChange ? "Buat password baru sebelum melanjutkan." : "Gunakan akun yang diberikan oleh administrator Anda."}</p>
              </div>

              <form className="access-form" onSubmit={mustChange ? submitChange : submit}>
                {!mustChange ? (
                  <>
                    <label className="access-field">
                      <span>Nama pengguna</span>
                      <input className="access-input" type="text" placeholder="Masukkan nama pengguna" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoComplete="username" required />
                    </label>
                    <label className="access-field">
                      <span>Password</span>
                      <PasswordInput className="access-input" placeholder="Masukkan password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
                    </label>
                  </>
                ) : (
                  <>
                    <label className="access-field">
                      <span>Password baru</span>
                      <PasswordInput className="access-input" placeholder="Minimal 8 karakter" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" minLength={8} required data-modal-initial-focus />
                    </label>
                    <label className="access-field">
                      <span>Ulangi password baru</span>
                      <PasswordInput className="access-input" placeholder="Ketik ulang password baru" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" minLength={8} required />
                    </label>
                  </>
                )}

                {notice && <div className="access-message notice" role="status">{notice}</div>}
                {err && <div className="access-message error" role="alert">{err}</div>}
                <button className="access-submit" disabled={busy || (!mustChange && (!pw || !username.trim())) || (mustChange && (newPw.length < 8 || confirmPw.length < 8))}>
                  <span>{busy ? "Memproses…" : mustChange ? "Simpan password baru" : "Masuk dengan aman"}</span>
                  {!busy && <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 10h12M10 4.5l5.5 5.5-5.5 5.5" /></svg>}
                </button>
              </form>

              <div className="access-assurance"><span><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg> Akses khusus personel</span><span>JAKARTA RAYA</span></div>
            </div>
          </section>
        </div>
      )}

      <footer className="landing-footer"><span>© TRIDENT JKT</span><span>JAKARTA</span><span>Built for continuity.</span></footer>
    </div>
  );
}

export default function Login() {
  return (
    <Suspense fallback={<main className="trident-landing loading-state"><span className="loading-orbit" />Memuat ruang kendali…</main>}>
      <LoginForm />
    </Suspense>
  );
}
