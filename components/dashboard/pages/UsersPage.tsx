"use client";

import { useEffect, useMemo, useState } from "react";
import type { Role, UserPublic } from "@/lib/types";
import { roleLabel } from "@/lib/permissions";
import { areaLabel } from "@/lib/areas";
import { useDashboard } from "../DashboardContext";
import { EmptyState, Icon } from "../ui";

function fmtLastSeen(ts: number | null | undefined): string {
  if (ts == null || !Number.isFinite(ts) || ts <= 0) return "Belum pernah online";
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "Baru saja";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} menit lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} hari lalu`;
  return new Date(ts).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }) + " WIB";
}

type StatusFilter = "all" | "active" | "pending" | "online";

export function UsersPage() {
  const d = useDashboard();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [areaFilter, setAreaFilter] = useState("");
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [pwTarget, setPwTarget] = useState<UserPublic | null>(null);
  const [onlineIds, setOnlineIds] = useState<string[]>([]);

  const me = d.me;
  const canAll = me?.role === "SUPER_ADMIN";
  const canPresence = d.canUsers;
  const userAreas = (u: UserPublic) => areaLabel(u.areaIds, d.areas);
  const onlineIdSet = useMemo(() => new Set(onlineIds), [onlineIds]);

  useEffect(() => {
    if (!canPresence) {
      setOnlineIds([]);
      return;
    }
    let cancelled = false;
    const refreshPresence = async () => {
      try {
        const response = await fetch("/api/presence", { cache: "no-store" });
        if (!response.ok) return;
        const payload = await response.json();
        const ids = Array.isArray(payload.onlineUsers)
          ? payload.onlineUsers.map((user: { id: string }) => user.id)
          : [];
        if (!cancelled) setOnlineIds(ids);
      } catch {
        // Presence is best-effort; keep the last successful result.
      }
    };
    void refreshPresence();
    const timer = window.setInterval(() => void refreshPresence(), 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [canPresence]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return d.users.filter((u) => {
      if (status === "active" && !u.active) return false;
      if (status === "pending" && u.active) return false;
      if (status === "online" && !onlineIdSet.has(u.id)) return false;
      if (areaFilter && !u.areaIds.includes(areaFilter) && !(areaFilter === "__all" && u.areaIds.length === 0)) return false;
      if (!q) return true;
      return [u.name, u.username, roleLabel(u.role), userAreas(u)].some((v) => v.toLowerCase().includes(q));
    });
  }, [d.users, d.areas, status, areaFilter, query, onlineIdSet]);

  const groups = [
    { title: "PIC JAK1", items: filtered.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak1")) },
    { title: "PIC JAK2", items: filtered.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak2")) },
    { title: "Other area PIC", items: filtered.filter((u) => u.role === "PIC_AREA" && !u.areaIds.some((id) => id === "jak1" || id === "jak2")) },
    { title: "Managers", items: filtered.filter((u) => u.role !== "PIC_AREA") },
  ].map((g) => ({
    ...g,
    items: [...g.items].sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)),
  })).filter((g) => g.items.length > 0);

  const pending = d.users.filter((u) => !u.active).length;
  const onlineCount = d.users.filter((u) => onlineIdSet.has(u.id)).length;
  const filters: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: d.users.length },
    { key: "active", label: "Active", count: d.users.filter((u) => u.active).length },
    { key: "pending", label: "Pending", count: pending },
  ];
  if (canPresence) filters.push({ key: "online", label: "Online", count: onlineCount });

  if (!me || !d.canUsers) {
    return <EmptyState title="Page unavailable" hint="This account does not have permission to manage users." />;
  }

  return (
    <div className="page users-page">
      <div className="section-toolbar">
        <div>
          <h2>Users & access</h2>
          <p>
            {d.users.length} registered users{pending ? ` · ${pending} pending activation` : ""}{canPresence ? ` · ${onlineCount} online now` : ""}. Only a Superuser can activate, reset, or deactivate accounts.
          </p>
        </div>
        {canAll && (
          <button className="btn primary sm" onClick={() => setAddOpen(true)}>
            <Icon name="plus" size={15} /> Add user
          </button>
        )}
      </div>

      <div className="filter-bar compact" role="tablist" aria-label="User status filter">
        {filters.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={status === f.key}
            className={`filter-chip neutral${status === f.key ? " on" : ""}`}
            onClick={() => setStatus(f.key)}
          >
            {f.label}<span className="chip-count mono">{f.count}</span>
          </button>
        ))}
        <div className="filter-spacer" />
        <label className="search-box compact">
          <Icon name="search" size={15} />
          <input
            type="search"
            name="user-search"
            autoComplete="off"
            placeholder="Search name / username…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select className="compact-select" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label="User area filter">
          <option value="">All areas</option>
          <option value="__all">No area (superuser)</option>
          {d.areas.filter((a)=>{const id=String(a.id??'').toLowerCase(); const code=String(a.code??'').trim().toLowerCase(); const name=String(a.name??'').trim().toLowerCase(); return !(id==='all'||code==='all'||code==='all area'||name==='all area'||name==='all'||name==='semua area');}).map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
        </select>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          title={status === "online" ? "No users online" : d.users.length ? "No matching users" : "No users yet"}
          hint={status === "online" ? "Users appear here while active in the app." : d.users.length ? "Change the filter or search query." : "Add a new user."}
        />
      ) : (
        <div className="user-groups">
          {groups.map((g) => (
            <section key={g.title} className="user-group panel">
              <h3>{g.title} <span className="count-pill mono">{g.items.length}</span></h3>
              {g.items.map((u) => {
                const isOnline = onlineIdSet.has(u.id);
                return (
                <div key={u.id} className="user-row">
                  <div className="user-avatar">{(u.name || u.username).slice(0, 1).toUpperCase()}</div>
                  <div className="user-main">
                    <b>{u.name}</b>
                    <span className="dim">@{u.username}</span>
                    <small>{roleLabel(u.role)} · {userAreas(u)}</small>
                    {canPresence && u.active && (
                      <small className="dim">{isOnline ? "Online sekarang" : `Terakhir online: ${fmtLastSeen(u.lastSeenAt)}`}</small>
                    )}
                  </div>
                  <span className={`pill ${!u.active ? "warn" : canPresence ? (isOnline ? "teal" : "muted") : "teal"}`}>
                    {!u.active ? "Pending" : canPresence ? (isOnline ? "Online" : "Offline") : "Active"}
                  </span>
                  {canAll && u.id !== me.id && (
                    <div className="user-actions">
                      <button className="btn sm" onClick={() => setPwTarget(u)}>
                        {u.active ? "Reset password" : "Set password"}
                      </button>
                      {u.active && <DeactivateButton user={u} meId={me.id} />}
                    </div>
                  )}
                </div>
                );
              })}
            </section>
          ))}
        </div>
      )}

      {addOpen && canAll && <AddUserModal areas={d.areas} onClose={() => setAddOpen(false)} />}
      {pwTarget && canAll && (
        <SetPasswordModal user={pwTarget} onClose={() => setPwTarget(null)} />
      )}
    </div>
  );
}

function DeactivateButton({ user, meId }: { user: UserPublic; meId: string }) {
  const d = useDashboard();
  const [busy, setBusy] = useState(false);
  async function run() {
    if (user.id === meId) return;
    if (!window.confirm(`Deactivate user ${user.username}?`)) return;
    setBusy(true);
    try {
      const r = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [user.id] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Failed to deactivate user");
      d.setUsers((prev) => prev.filter((x) => x.id !== user.id));
      d.say(`User ${user.username} deactivated.`);
    } catch (e) {
      d.say(e instanceof Error ? e.message : "Failed to deactivate user", true);
    } finally {
      setBusy(false);
    }
  }
  return <button className="btn sm danger" onClick={() => void run()} disabled={busy}>Deactivate</button>;
}

function AddUserModal({ areas, onClose }: { areas: { id: string; code: string; name: string }[]; onClose: () => void }) {
  const d = useDashboard();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("fiberstar2026");
  const [role, setRole] = useState<Role>("PIC_AREA");
  const [areaId, setAreaId] = useState(d.me?.areaIds[0] || areas[0]?.id || "");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const areaIds = role === "SUPER_ADMIN" ? [] : role === "LEADER_AREA" ? areas.map((a) => a.id) : [areaId];
      const r = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), name: name.trim(), password, role, areaIds }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Failed to add user");
      if (j.user) d.setUsers((prev) => [...prev, j.user as UserPublic]);
      d.say(`User ${username.trim()} added.`);
      onClose();
    } catch (e) {
      d.say(e instanceof Error ? e.message : "Failed to add user", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)} role="dialog" aria-label="Add user">
        <header className="modal-head">
          <div>
            <h3>Add user</h3>
            <p className="modal-sub">Default password: <b>fiberstar2026</b>. The user must change it on first sign in (except superadmin).</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>
        <div className="modal-body form-grid">
          <label className="form-label">Full name
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="off" required />
          </label>
          <label className="form-label">Username
            <input className="field" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="name.surname" autoCapitalize="none" autoComplete="off" required />
          </label>
          <label className="form-label">Initial password (default)
            <input className="field" type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="fiberstar2026" autoComplete="off" minLength={8} required />
          </label>
          <label className="form-label">Role
            <select className="field" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="PIC_AREA">PIC Area</option>
              <option value="LEADER_AREA">City Leader</option>
              <option value="SUPER_ADMIN">Superuser</option>
            </select>
          </label>
          {role === "PIC_AREA" && (
            <label className="form-label">Area
              <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                {areas.filter((a)=>{const id=String(a.id??'').toLowerCase(); const code=String(a.code??'').trim().toLowerCase(); const name=String(a.name??'').trim().toLowerCase(); return !(id==='all'||code==='all'||code==='all area'||name==='all area'||name==='all'||name==='semua area');}).map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
              </select>
            </label>
          )}
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary sm" disabled={busy || !name.trim() || !username.trim() || password.length < 8 || (role === "PIC_AREA" && !areaId)}>
            {busy ? "Saving…" : "Add user"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function SetPasswordModal({ user, onClose }: { user: UserPublic; onClose: () => void }) {
  const d = useDashboard();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || password.length < 8 || password !== confirm) return;
    setBusy(true);
    try {
      const r = await fetch("/api/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: user.id, password, active: true }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Failed to set password");
      if (j.user) {
        const updated = j.user as UserPublic;
        d.setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      }
      d.say(`Password for ${user.username} updated and account activated.`);
      onClose();
    } catch (e) {
      d.say(e instanceof Error ? e.message : "Failed to set password", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)} role="dialog" aria-label="Set user password">
        <header className="modal-head">
          <div>
            <h3>{user.active ? "Reset password" : "Set password"}</h3>
            <p className="modal-sub">Account <b>@{user.username}</b> will be activated after the password is saved.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>
        <div className="modal-body form-grid">
          <label className="form-label">New password
            <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" required />
          </label>
          <label className="form-label">Repeat password
            <input className="field" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} autoComplete="new-password" required />
          </label>
          {password && confirm && password !== confirm && <p className="inline-warn">Password confirmation does not match.</p>}
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary sm" disabled={busy || password.length < 8 || password !== confirm}>
            {busy ? "Saving…" : "Save & activate"}
          </button>
        </footer>
      </form>
    </div>
  );
}
