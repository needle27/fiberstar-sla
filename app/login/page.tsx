"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function PasswordInput(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <span className="pw-wrap">
      <input {...props} type={show ? "text" : "password"} />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Sembunyikan" : "Lihat"}
        aria-pressed={show}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {show && <path d="M4 4l16 16" />}
        </svg>
      </button>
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
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const router = useRouter();
  const search = useSearchParams();

  useEffect(() => {
    // Set by the self-service password change flow after the session is invalidated.
    if (sessionStorage.getItem("fs_pw_changed") === "1") {
      sessionStorage.removeItem("fs_pw_changed");
      setNotice("Password berhasil diubah. Masuk dengan password baru Anda.");
    } else if (search.get("force") === "1") {
      setNotice("Akun Anda wajib ganti password sebelum melanjutkan. Masuk dengan password saat ini, lalu buat password baru.");
    }
  }, [search]);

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
      setErr(j.error ?? "Login failed.");
      return;
    }
    if (j.mustSetPassword) {
      setMustChange(true);
      setNotice("Ini login pertama Anda. Ganti password sebelum melanjutkan.");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  async function submitChange(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (newPw.length < 8) { setErr("New password must be at least 8 characters."); return; }
    if (newPw !== confirmPw) { setErr("New password confirmation does not match."); return; }
    if (newPw === pw) { setErr("New password must be different from the current password."); return; }
    setBusy(true);
    const r = await fetch("/api/me/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: pw, newPassword: newPw }),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r.ok) {
      setErr(j.error ?? "Failed to change password.");
      return;
    }
    // Password changed and session invalidated by API; ask user to sign in with new password.
    setMustChange(false);
    setPw("");
    setNewPw("");
    setConfirmPw("");
    setNotice("Password berhasil diubah. Masuk dengan password baru Anda.");
  }

  return (
    <main className="login-page">
      <form className="login" onSubmit={mustChange ? submitChange : submit}>
        <div className="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v18" />
            <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
            <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
          </svg>
        </div>
        <h1>TRIDENT JKT</h1>
        <p className="login-sub">Jakarta Raya — Do Better</p>
        <p>{mustChange ? "Create a new password for your account." : "Sign in to view the SLA dashboard."}</p>

        {!mustChange ? (
          <>
            <input type="text" placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoCapitalize="none" autoComplete="username" />
            <PasswordInput placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
          </>
        ) : (
          <>
            <label className="login-field">
              <span>New password</span>
              <PasswordInput placeholder="At least 8 characters" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoFocus autoComplete="new-password" minLength={8} required />
            </label>
            <label className="login-field">
              <span>Repeat new password</span>
              <PasswordInput placeholder="Repeat new password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} autoComplete="new-password" minLength={8} required />
            </label>
          </>
        )}

        {notice && <div className="notice">{notice}</div>}
        {err && <div className="err">{err}</div>}
        <button className="btn primary" disabled={busy || (!mustChange && (!pw || !username.trim())) || (mustChange && (newPw.length < 8 || confirmPw.length < 8))}>
          {busy ? "Processing…" : mustChange ? "Save new password" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

export default function Login() {
  return (
    <Suspense fallback={<main className="login-page"><div className="login"><p>Memuat…</p></div></main>}>
      <LoginForm />
    </Suspense>
  );
}
