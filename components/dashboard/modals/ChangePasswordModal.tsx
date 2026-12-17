"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ChangePasswordModal({
  username,
  onClose,
  onError,
}: {
  username: string;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password confirmation does not match.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/me/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const j = await r.json().catch(() => ({})) as { error?: string; requireLogin?: boolean };
      if (!r.ok) throw new Error(j.error ?? "Failed to change password.");

      // The API bumps sessionVersion, so this session is already invalid. Send the
      // user to login and show a durable message there (toast would vanish on navigate).
      sessionStorage.setItem("fs_pw_changed", "1");
      onClose();
      router.replace("/login");
      router.refresh();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to change password.";
      setError(message);
      onError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Change my password</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <p className="modal-sub">
          Account <b>@{username}</b>. Enter the current password, then a new password of at least 8 characters.
          You will need to sign in again after it succeeds.
        </p>
        <form className="modal-form" style={{ display: "grid", gap: 10 }} onSubmit={submit}>
          <label>Current password
            <input className="field" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
          </label>
          <label>New password
            <input className="field" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required />
          </label>
          <label>Repeat new password
            <input className="field" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={8} required />
          </label>
          {error && <div className="err" style={{ color: "var(--crit)", fontSize: 13 }}>{error}</div>}
          <div className="modal-foot" style={{ padding: 0 }}>
            <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn primary sm" disabled={busy || !currentPassword || newPassword.length < 8 || newPassword !== confirmPassword}>
              {busy ? "Saving…" : "Save password"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
