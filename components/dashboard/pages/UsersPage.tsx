"use client";

import { useMemo, useState } from "react";
import type { Role, UserPublic } from "@/lib/types";
import { roleLabel } from "@/lib/permissions";
import { useDashboard } from "../DashboardContext";
import { EmptyState, Icon } from "../ui";

type StatusFilter = "all" | "active" | "pending";

export function UsersPage() {
  const d = useDashboard();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [areaFilter, setAreaFilter] = useState("");
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [pwTarget, setPwTarget] = useState<UserPublic | null>(null);

  const me = d.me;
  const canAll = me?.role === "SUPER_ADMIN";
  const areaLabel = (u: UserPublic) => u.areaIds.length
    ? u.areaIds.map((id) => d.areas.find((a) => a.id === id)?.code ?? id).join(", ")
    : "Semua area";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return d.users.filter((u) => {
      if (status === "active" && !u.active) return false;
      if (status === "pending" && u.active) return false;
      if (areaFilter && !u.areaIds.includes(areaFilter) && !(areaFilter === "__all" && u.areaIds.length === 0)) return false;
      if (!q) return true;
      return [u.name, u.username, roleLabel(u.role), areaLabel(u)].some((v) => v.toLowerCase().includes(q));
    });
  }, [d.users, d.areas, status, areaFilter, query]);

  const groups = [
    { title: "PIC · Jakarta Barat", items: filtered.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak1")) },
    { title: "PIC · Jakarta Utara", items: filtered.filter((u) => u.role === "PIC_AREA" && u.areaIds.includes("jak2")) },
    { title: "PIC · area lain", items: filtered.filter((u) => u.role === "PIC_AREA" && !u.areaIds.some((id) => id === "jak1" || id === "jak2")) },
    { title: "Pengelola", items: filtered.filter((u) => u.role !== "PIC_AREA") },
  ].map((g) => ({
    ...g,
    items: [...g.items].sort((a, b) => Number(a.active) - Number(b.active) || a.name.localeCompare(b.name)),
  })).filter((g) => g.items.length > 0);

  const pending = d.users.filter((u) => !u.active).length;

  if (!me || !d.canUsers) {
    return <EmptyState title="Halaman tidak tersedia" hint="Akun ini tidak memiliki hak untuk mengelola pengguna." />;
  }

  return (
    <div className="page users-page">
      <div className="section-toolbar">
        <div>
          <h2>Pengguna dan akses</h2>
          <p>
            {d.users.length} akun terdaftar{pending ? ` · ${pending} menunggu aktivasi` : ""}. Hanya Superuser yang dapat mengaktifkan, mereset, atau menonaktifkan akun.
          </p>
        </div>
        {canAll && (
          <button className="btn primary sm" onClick={() => setAddOpen(true)}>
            <Icon name="plus" size={15} /> Tambah akun
          </button>
        )}
      </div>

      <div className="filter-bar compact" role="tablist" aria-label="Filter status akun">
        {([
          { key: "all", label: "Semua", count: d.users.length },
          { key: "active", label: "Aktif", count: d.users.filter((u) => u.active).length },
          { key: "pending", label: "Pending", count: pending },
        ] as const).map((f) => (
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
            placeholder="Cari nama / username…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select className="compact-select" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label="Filter area akun">
          <option value="">Semua area</option>
          <option value="__all">Tanpa area (superuser)</option>
          {d.areas.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
        </select>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          title={d.users.length ? "Tidak ada akun yang cocok" : "Belum ada akun"}
          hint={d.users.length ? "Ubah filter atau kata kunci pencarian." : "Tambahkan akun manual atau impor dari data sebelumnya."}
        />
      ) : (
        <div className="user-groups">
          {groups.map((g) => (
            <section key={g.title} className="user-group panel">
              <h3>{g.title} <span className="count-pill mono">{g.items.length}</span></h3>
              {g.items.map((u) => (
                <div key={u.id} className="user-row">
                  <div className="user-avatar">{(u.name || u.username).slice(0, 1).toUpperCase()}</div>
                  <div className="user-main">
                    <b>{u.name}</b>
                    <span className="dim">@{u.username}</span>
                    <small>{roleLabel(u.role)} · {areaLabel(u)}</small>
                  </div>
                  <span className={`pill ${u.active ? "teal" : "warn"}`}>{u.active ? "Aktif" : "Pending"}</span>
                  {canAll && u.id !== me.id && (
                    <div className="user-actions">
                      <button className="btn sm" onClick={() => setPwTarget(u)}>
                        {u.active ? "Reset password" : "Atur password"}
                      </button>
                      {u.active && <DeactivateButton user={u} meId={me.id} />}
                    </div>
                  )}
                </div>
              ))}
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
    if (!window.confirm(`Nonaktifkan akun ${user.username}?`)) return;
    setBusy(true);
    try {
      const r = await fetch("/api/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [user.id] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Gagal menonaktifkan akun");
      d.setUsers((prev) => prev.filter((x) => x.id !== user.id));
      d.say(`Akun ${user.username} dinonaktifkan.`);
    } catch (e) {
      d.say(e instanceof Error ? e.message : "Gagal menonaktifkan akun", true);
    } finally {
      setBusy(false);
    }
  }
  return <button className="btn sm danger" onClick={() => void run()} disabled={busy}>Nonaktifkan</button>;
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
      if (!r.ok) throw new Error(j.error || "Gagal menambah akun");
      if (j.user) d.setUsers((prev) => [...prev, j.user as UserPublic]);
      d.say(`Akun ${username.trim()} berhasil ditambahkan.`);
      onClose();
    } catch (e) {
      d.say(e instanceof Error ? e.message : "Gagal menambah akun", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)} role="dialog" aria-label="Tambah akun">
        <header className="modal-head">
          <div>
            <h3>Tambah akun</h3>
            <p className="modal-sub">Password default: <b>fiberstar2026</b>. Pengguna wajib ganti password saat login pertama (kecuali superadmin).</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup"><Icon name="close" size={18} /></button>
        </header>
        <div className="modal-body form-grid">
          <label className="form-label">Nama lengkap
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama lengkap" autoComplete="off" required />
          </label>
          <label className="form-label">Username
            <input className="field" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="nama.belakang" autoCapitalize="none" autoComplete="off" required />
          </label>
          <label className="form-label">Password awal (default)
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
                {areas.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn sm" onClick={onClose}>Batal</button>
          <button type="submit" className="btn primary sm" disabled={busy || !name.trim() || !username.trim() || password.length < 8 || (role === "PIC_AREA" && !areaId)}>
            {busy ? "Menyimpan…" : "Tambah akun"}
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
      if (!r.ok) throw new Error(j.error || "Gagal mengatur password");
      if (j.user) {
        const updated = j.user as UserPublic;
        d.setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      }
      d.say(`Password akun ${user.username} diperbarui dan akun aktif.`);
      onClose();
    } catch (e) {
      d.say(e instanceof Error ? e.message : "Gagal mengatur password", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => void submit(e)} role="dialog" aria-label="Atur password akun">
        <header className="modal-head">
          <div>
            <h3>{user.active ? "Reset password" : "Atur password"}</h3>
            <p className="modal-sub">Akun <b>@{user.username}</b> akan aktif setelah password disimpan.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Tutup"><Icon name="close" size={18} /></button>
        </header>
        <div className="modal-body form-grid">
          <label className="form-label">Password baru
            <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="new-password" required />
          </label>
          <label className="form-label">Ulangi password
            <input className="field" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} autoComplete="new-password" required />
          </label>
          {password && confirm && password !== confirm && <p className="inline-warn">Konfirmasi password tidak cocok.</p>}
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn sm" onClick={onClose}>Batal</button>
          <button type="submit" className="btn primary sm" disabled={busy || password.length < 8 || password !== confirm}>
            {busy ? "Menyimpan…" : "Simpan & aktifkan"}
          </button>
        </footer>
      </form>
    </div>
  );
}
