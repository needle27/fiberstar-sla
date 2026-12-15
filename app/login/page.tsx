"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Login() {
  const [username, setUsername] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const r = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password: pw }),
    });
    setBusy(false);
    if (r.ok) {
      router.replace("/");
      router.refresh();
    } else {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setErr(j.error ?? "Login gagal.");
    }
  }

  return (
    <main className="login-page">
      <form className="login" onSubmit={submit}>
        <div className="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3v18" />
            <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
            <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
          </svg>
        </div>
        <h1>TRIDENT JKT</h1>
        <p className="login-sub">West, north, center — do better</p>
        <p>Masuk untuk melihat dashboard SLA.</p>
        <input type="text" placeholder="Username (contoh: pic / leader / superadmin)" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoCapitalize="none" />
        <input type="password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <div className="err">{err}</div>}
        <button className="btn primary" disabled={busy || !pw || !username.trim()}>{busy ? "Checking…" : "Sign in"}</button>
        <p style={{ marginTop: 12, fontSize: 12, color: "var(--muted)" }}>
          Default (jika belum ada user): <code>superadmin</code>, <code>pic</code>, <code>leader</code> dengan password dari <code>APP_PASSWORD</code>.
        </p>
      </form>
    </main>
  );
}
