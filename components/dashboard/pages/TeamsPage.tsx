"use client";

import { useMemo, useState } from "react";
import { teamLabel } from "@/lib/teams";
import { SLA_TARGET, formatDurationShort } from "@/lib/sla";
import type { Team } from "@/lib/types";
import { useDashboard } from "../DashboardContext";
import { EmptyState, Icon, Skeleton } from "../ui";

type Tab = "ranking" | "kelola";

function newTeam(areaId: string): Team {
  const ts = Date.now();
  return {
    id: `t-new-${ts.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    code: "",
    name: "",
    members: "",
    area: "",
    areaId,
    isActive: true,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function TeamsPage() {
  const d = useDashboard();
  const [tab, setTab] = useState<Tab>("ranking");
  const [showEmpty, setShowEmpty] = useState(false);
  const [editing, setEditing] = useState<Team | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [teamQuery, setTeamQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState("");

  const ranking = useMemo(
    () => d.kTeams.filter((t) => showEmpty || t.total > 0),
    [d.kTeams, showEmpty],
  );
  const emptyCount = d.kTeams.filter((t) => t.total === 0).length;

  const managed = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    const byCode = new Map<string, Team>();
    for (const t of d.teams) {
      const key = t.code.trim().toLowerCase();
      if (!key) continue;
      const prev = byCode.get(key);
      if (!prev || t.updatedAt > prev.updatedAt) byCode.set(key, t);
    }
    const latest = new Set([...byCode.values()].map((t) => t.id));
    return d.teams
      .filter((t) => showInactive || t.isActive !== false)
      .filter((t) => !areaFilter || (t.areaId || "") === areaFilter || (t.area || "").toUpperCase() === d.areas.find((a) => a.id === areaFilter)?.code)
      .filter((t) => !q || [t.code, t.name, t.members ?? "", teamLabel(t)].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) || teamLabel(a).localeCompare(teamLabel(b)))
      .map((t) => ({ team: t, duplicate: !latest.has(t.id) }));
  }, [d.teams, showInactive, teamQuery, areaFilter, d.areas]);

  const duplicates = useMemo(() => {
    const groups = new Map<string, Team[]>();
    for (const t of d.teams) {
      const key = t.code.trim().toLowerCase();
      if (!key) continue;
      const g = groups.get(key) ?? [];
      g.push(t);
      groups.set(key, g);
    }
    const out: { code: string; items: Team[] }[] = [];
    for (const items of groups.values()) {
      if (items.length < 2) continue;
      const keep = [...items].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      out.push({ code: keep.code, items: items.filter((t) => t.id !== keep.id) });
    }
    return out;
  }, [d.teams]);

  const areaCode = (t: Team) =>
    (t.areaId ? d.areas.find((a) => a.id === t.areaId)?.code : t.area) ||
    t.areaId?.toUpperCase() ||
    "—";

  return (
    <div className="page teams-page">
      <div className="tabs" role="tablist" aria-label="Halaman tim">
        <button role="tab" aria-selected={tab === "ranking"} className={`tab${tab === "ranking" ? " on" : ""}`} onClick={() => setTab("ranking")}>
          Peringkat
        </button>
        <button role="tab" aria-selected={tab === "kelola"} className={`tab${tab === "kelola" ? " on" : ""}`} onClick={() => setTab("kelola")}>
          Kelola tim
          {duplicates.length > 0 && <span className="tab-alert" title="Ada kode tim duplikat" />}
        </button>
      </div>

      {tab === "ranking" ? (
        <>
          <div className="section-toolbar">
            <div>
              <h2>Peringkat kinerja tim</h2>
              <p>
                Berdasarkan tiket periode <b>{d.periodLabel}</b> · target SLA {SLA_TARGET}%
              </p>
            </div>
            <div className="toolbar-actions">
              <select className="compact-select" value={d.period} onChange={(e) => d.setPeriod(e.target.value as typeof d.period)} aria-label="Periode peringkat">
                {[
                  { key: "today", label: "Hari ini" },
                  { key: "7d", label: "7 hari" },
                  { key: "month", label: "Bulan ini" },
                  { key: "all", label: "Semua" },
                ].map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              <button className={`btn sm${showEmpty ? " primary" : ""}`} onClick={() => setShowEmpty((v) => !v)}>
                {showEmpty ? "Sembunyikan tim tanpa tiket" : `Tampilkan tim tanpa tiket (${emptyCount})`}
              </button>
            </div>
          </div>

          {!d.loaded ? (
            <Skeleton rows={4} />
          ) : ranking.length === 0 ? (
            <EmptyState title="Belum ada peringkat" hint="Tiket yang masuk periode ini akan muncul di sini." />
          ) : (
            <div className="rank-grid">
              {ranking.map((t) => (
                <article key={t.code} className={`rank-card tier-${t.tier}`}>
                  <header className="rank-head">
                    <span className="rank-no">{t.rank ? `#${t.rank}` : "—"}</span>
                    <span className="pill">{t.tierLabel}</span>
                  </header>
                  <h3>{t.team}</h3>
                  {t.team !== t.code && <p className="rank-code mono">{t.code}</p>}
                  <div className="rank-pct mono">{t.pct == null ? "–" : `${t.pct.toFixed(t.pct === 100 ? 0 : 1)}%`}</div>
                  <div className="rank-meter"><i style={{ width: `${t.pct ?? 0}%` }} /></div>
                  <p className="rank-motivation">{t.motivation}</p>
                  <dl className="rank-stats">
                    <div><dt>Tepat waktu</dt><dd>{t.met}</dd></div>
                    <div><dt>Over SLA</dt><dd>{t.breached}</dd></div>
                    <div><dt>MTTR</dt><dd>{formatDurationShort(t.mttrSeconds)}</dd></div>
                    <div><dt>Total</dt><dd>{t.total}</dd></div>
                  </dl>
                  <button className="btn sm" onClick={() => void d.copyTeamWA(t)}>
                    <Icon name="chat" size={14} /> Salin rekap WA
                  </button>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="section-toolbar">
            <div>
              <h2>Kelola tim lapangan</h2>
              <p>Tim dengan kode sama akan digabung dalam peringkat. Nonaktifkan duplikat untuk merapikan daftar.</p>
            </div>
            <div className="toolbar-actions">
              <label className="search-box compact">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  name="team-search"
                  autoComplete="off"
                  placeholder="Cari kode / nama tim…"
                  value={teamQuery}
                  onChange={(e) => setTeamQuery(e.target.value)}
                />
              </label>
              <select className="compact-select" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label="Filter area tim">
                <option value="">Semua area</option>
                {d.areas.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
              </select>
              <label className="check-line">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                Tampilkan nonaktif
              </label>
              {d.canTeam && (
                <button className="btn primary sm" onClick={() => setEditing(newTeam(d.selectedAreaId || areaFilter))}>
                  <Icon name="plus" size={15} /> Tim baru
                </button>
              )}
            </div>
          </div>

          {duplicates.length > 0 && d.canTeam && (
            <div className="cleanup-banner">
              <div>
                <b>{duplicates.length} kode tim memiliki duplikat</b>
                <p>
                  {duplicates.map((g) => `${g.code} (${g.items.length})`).join(", ")}. Data duplikat tetap tersimpan namun dinonaktifkan; tiket tidak berubah.
                </p>
              </div>
              <button
                className="btn sm"
                onClick={() => d.deactivateTeams(duplicates.flatMap((g) => g.items.map((t) => t.id)))}
              >
                Nonaktifkan duplikat
              </button>
            </div>
          )}

          {!d.loaded ? (
            <Skeleton rows={5} />
          ) : managed.length === 0 ? (
            <EmptyState title="Belum ada tim terdaftar" hint="Tambahkan tim baru atau tempel tiket agar tim terdeteksi otomatis." />
          ) : (
            <div className="manage-list">
              {managed.map(({ team: t, duplicate }) => {
                const active = t.isActive !== false;
                return (
                  <div key={t.id} className={`manage-row${active ? "" : " is-off"}${duplicate ? " is-dup" : ""}`}>
                    <div className="manage-main">
                      <div className="manage-line">
                        <b>{teamLabel(t)}</b>
                        <span className="pill mono">{t.code || "—"}</span>
                        {!active && <span className="pill muted">Nonaktif</span>}
                        {duplicate && <span className="pill warn">Duplikat</span>}
                      </div>
                      <div className="manage-sub">
                        {areaCode(t)} · {t.members ? `${t.members} anggota` : "Anggota belum diisi"}
                      </div>
                    </div>
                    {d.canTeam && (
                      <div className="manage-actions">
                        <button className="btn sm" onClick={() => setEditing({ ...t })}><Icon name="edit" size={14} /> Ubah</button>
                        {active ? (
                          <button className="btn sm" onClick={() => d.deactivateTeams([t.id])}><Icon name="close" size={14} /> Nonaktifkan</button>
                        ) : (
                          <button className="btn sm" onClick={() => d.saveTeam({ ...t, isActive: true }, `Tim ${teamLabel(t)} diaktifkan kembali.`)}>
                            <Icon name="check" size={14} /> Aktifkan
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {editing && d.canTeam && (
        <TeamEditor
          team={editing}
          isNew={editing.id.startsWith("t-new-")}
          areas={d.areas}
          onClose={() => setEditing(null)}
          onSave={(next, msg) => { d.saveTeam(next, msg); setEditing(null); }}
        />
      )}
    </div>
  );
}

function TeamEditor({
  team, isNew, areas, onClose, onSave,
}: {
  team: Team;
  isNew: boolean;
  areas: { id: string; code: string; name: string }[];
  onClose: () => void;
  onSave: (team: Team, msg: string) => void;
}) {
  const [code, setCode] = useState(team.code);
  const [name, setName] = useState(team.name);
  const [members, setMembers] = useState(team.members ?? "");
  const [areaId, setAreaId] = useState(team.areaId ?? "");

  function submit() {
    if (!code.trim()) return;
    const area = areas.find((a) => a.id === areaId);
    onSave(
      { ...team, code: code.trim().toUpperCase(), name: name.trim(), members, areaId, area: area?.code ?? "" },
      isNew ? `Tim ${name || code} ditambahkan.` : `Tim ${name || code} diperbarui.`,
    );
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit tim">
        <header className="modal-head">
          <div>
            <h3>{isNew ? "Tim baru" : "Ubah tim"}</h3>
            <p className="modal-sub">Kode tim dipakai tiket sebagai penghubung data.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Tutup"><Icon name="close" size={18} /></button>
        </header>
        <div className="modal-body form-grid">
          <label className="form-label">Kode tim
            <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Contoh: JKT-1" autoComplete="off" />
          </label>
          <label className="form-label">Nama tim
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama yang mudah dikenali" autoComplete="off" />
          </label>
          <label className="form-label">Anggota
            <input className="field" value={members} onChange={(e) => setMembers(e.target.value)} placeholder="Daftar anggota / PIC" autoComplete="off" />
          </label>
          <label className="form-label">Area
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">—</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name && a.name !== a.code ? `${a.code} — ${a.name}` : a.code}</option>)}
            </select>
          </label>
        </div>
        <footer className="modal-foot">
          <button className="btn sm" onClick={onClose}>Batal</button>
          <button className="btn primary sm" onClick={submit} disabled={!code.trim()}>Simpan</button>
        </footer>
      </div>
    </div>
  );
}
