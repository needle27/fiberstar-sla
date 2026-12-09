"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Login() {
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
      body: JSON.stringify({ password: pw }),
    });
    setBusy(false);
    if (r.ok) {
      router.replace("/");
      router.refresh();
    } else setErr("Password salah.");
  }

  return (
    <main className="login-page">
      <form className="login" onSubmit={submit}>
        <div className="logo"><i /></div>
        <h1>FiberStar SLA</h1>
        <p>Masukkan password tim untuk melihat dashboard.</p>
        <input type="password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        {err && <div className="err">{err}</div>}
        <button className="btn primary" disabled={busy || !pw}>{busy ? "Memeriksa…" : "Masuk"}</button>
      </form>
    </main>
  );
}
