"use client";

import { useState } from "react";
import type { Area, Role, SessionUser, UserPublic } from "@/lib/types";
import { canManageUsers, roleLabel } from "@/lib/permissions";

export function UsersModal({
  me,
  users,
  areas,
  onClose,
  onSaved,
  onDeleted,
  onError,
  onInfo,
}: {
  me: SessionUser;
  users: UserPublic[];
  areas: Area[];
  onClose: () => void;
  onSaved: (u: UserPublic) => void;
  onDeleted: (id: string) => void;
  onError: (msg: string) => void;
  onInfo: (msg: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("PIC_AREA");
  const [areaId, setAreaId] = useState(me.areaIds[0] || areas[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState<UserPublic | null>(null);
  const [accountPassword, setAccountPassword] = useState("");
  const canAll = me.role === "SUPER_ADMIN";

  async function addUser() {
    setBusy(true);
    try {
      const areaIds = role === "SUPER_ADMIN" ? [] : role === "LEADER_AREA" ? areas.map((a) => a.id) : [areaId];
      const r = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, name, password, role, areaIds }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal menambah akun");
      if (j.user) onSaved(j.user as UserPublic);
      setUsername(""); setName(""); setPassword(""); setRole("PIC_AREA");
      onInfo(`Akun ${username} berhasil ditambahkan.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gagal menambah akun");
    } finally {
      setBusy(false);
    }
  }

  async function saveAccountPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!canAll || !passwordTarget || accountPassword.length < 8) return;
    setBusy(true);
    try {
      const r = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: passwordTarget.id, password: accountPassword, active: true }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal mengaktifkan akun");
      if (j.user) onSaved(j.user as UserPublic);
      onInfo(`Password akun ${passwordTarget.username} diperbarui dan akun aktif.`);
      setPasswordTarget(null);
      setAccountPassword("");
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gagal mengatur password");
    } finally {
      setBusy(false);
    }
  }

  async function deactivateUser(user: UserPublic) {
    if (!canAll || user.id === me.id) return;
    if (!confirm(`Nonaktifkan akun ${user.username}?`)) return;
    try {
      const r = await fetch("/api/users", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [user.id] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal menonaktifkan akun");
      onDeleted(user.id);
      onInfo(`Akun ${user.username} dinonaktifkan.`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Gagal menonaktifkan akun");
    }
  }

  const areaLabel = (u: UserPublic) => u.areaIds.length
    ? u.areaIds.map((id) => areas.find((area) => area.id === id)?.code ?? id).join(", ")
    : "Semua area";
  const userGroups = [
    { title: "PIC JAK1", items: users.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak1")).sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
    { title: "PIC JAK2", items: users.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak2")).sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
    { title: "PIC area lain / belum dipetakan", items: users.filter((u) => u.role === "PIC_AREA" && !u.areaIds.some((id) => id === "jak1" || id === "jak2")).sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
    { title: "Pengelola", items: users.filter((u) => u.role !== "PIC_AREA").sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)) },
  ].filter((group) => group.items.length > 0);
  const pendingCount = users.filter((u) => !u.active).length;

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Kelola akun</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          {pendingCount ? `${pendingCount} akun menunggu password dan aktivasi.` : "Kelola akun serta hak akses pengguna."}
        </p>

        {canManageUsers(me.role) && (
          <details className="user-add-details">
            <summary>Tambah akun manual</summary>
            <div className="modal-form" style={{ display: "grid", gap: 10, paddingTop: 12 }}>
              <label>Nama<input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama lengkap" /></label>
              <label>Username<input className="field" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="contoh: nama.belakang" autoCapitalize="none" /></label>
              <label>Password awal<input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimal 8 karakter" /></label>
              <label>Role
                <select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                  <option value="PIC_AREA">PIC Area</option>
                  {canAll && <option value="LEADER_AREA">City Leader</option>}
                  {canAll && <option value="SUPER_ADMIN">Superuser</option>}
                </select>
              </label>
              {role === "PIC_AREA" && <label>Area
                <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                  {areas.map((area) => <option key={area.id} value={area.id}>{area.code}</option>)}
                </select>
              </label>}
              <button className="btn primary" onClick={addUser} disabled={busy || !name.trim() || !username.trim() || password.length < 8 || (role === "PIC_AREA" && !areaId)}>{busy ? "Menyimpan…" : "Tambah akun"}</button>
            </div>
          </details>
        )}

        <div className="user-groups">
          {userGroups.map((group) => (
            <section key={group.title} className="user-group">
              <h4>{group.title}</h4>
              {group.items.map((u) => (
                <div key={u.id} className="user-row">
                  <div className="user-row-main">
                    <b>{u.name}</b>
                    <span>@{u.username}</span>
                    <small>{roleLabel(u.role)} · {areaLabel(u)}</small>
                  </div>
                  <span className={`user-state ${u.active ? "is-active" : "is-pending"}`}>
                    {u.active ? "Aktif" : "Pending"}
                  </span>
                  {canAll && u.id !== me.id && (
                    <div className="user-row-actions">
                      <button className="btn sm" onClick={() => { setPasswordTarget(u); setAccountPassword(""); }}>
                        {u.active ? "Reset password" : "Atur password"}
                      </button>
                      {u.active && <button className="btn sm danger" onClick={() => void deactivateUser(u)}>Nonaktifkan</button>}
                    </div>
                  )}
                  {passwordTarget?.id === u.id && (
                    <form className="user-password-form" onSubmit={saveAccountPassword}>
                      <label>Password baru<input autoComplete="new-password" className="field" type="password" value={accountPassword} onChange={(e) => setAccountPassword(e.target.value)} minLength={8} required /></label>
                      <button className="btn primary sm" disabled={busy || accountPassword.length < 8}>{busy ? "Menyimpan…" : "Simpan & aktifkan"}</button>
                      <button className="btn sm" type="button" onClick={() => setPasswordTarget(null)}>Batal</button>
                    </form>
                  )}
                </div>
              ))}
            </section>
          ))}
          {users.length === 0 && <div className="empty">Belum ada akun.</div>}
        </div>
      </div>
    </div>
  );
}

