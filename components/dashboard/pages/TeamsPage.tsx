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
    // Duplikat yang bermasalah = kode sama dalam area yang sama. Kode sama di area berbeda diizinkan (vendor all-area).
    const byCodeArea = new Map<string, Team>();
    for (const t of d.teams) {
      const code = t.code.trim().toLowerCase();
      if (!code) continue;
      const key = `${code}::${(t.areaId || t.area || "").trim().toLowerCase()}`;
      const prev = byCodeArea.get(key);
      if (!prev || t.updatedAt > prev.updatedAt) byCodeArea.set(key, t);
    }
    const latest = new Set([...byCodeArea.values()].map((t) => t.id));
    return d.teams
      .filter((t) => showInactive || t.isActive !== false)
      .filter((t) => !areaFilter || (t.areaId || "") === areaFilter || (t.area || "").toUpperCase() === d.areas.find((a) => a.id === areaFilter)?.code)
      .filter((t) => !q || [t.code, t.name, t.members ?? "", teamLabel(t)].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) || teamLabel(a).localeCompare(teamLabel(b)) || (a.areaId || "").localeCompare(b.areaId || ""))
      .map((t) => ({ team: t, duplicate: !latest.has(t.id) }));
  }, [d.teams, showInactive, teamQuery, areaFilter, d.areas]);

  const duplicates = useMemo(() => {
    const groups = new Map<string, Team[]>();
    for (const t of d.teams) {
      const code = t.code.trim().toLowerCase();
      if (!code) continue;
      const key = `${code}::${(t.areaId || t.area || "").trim().toLowerCase()}`;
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
      <div className="tabs" role="tablist" aria-label="Teams page">
        <button role="tab" aria-selected={tab === "ranking"} className={`tab${tab === "ranking" ? " on" : ""}`} onClick={() => setTab("ranking")}>
          Ranking
        </button>
        <button role="tab" aria-selected={tab === "kelola"} className={`tab${tab === "kelola" ? " on" : ""}`} onClick={() => setTab("kelola")}>
          Manage teams
          {duplicates.length > 0 && <span className="tab-alert" title="Duplicate team codes found" />}
        </button>
      </div>

      {tab === "ranking" ? (
        <>
          <div className="section-toolbar">
            <div>
              <h2>Team performance ranking</h2>
              <p>
                Based on tickets in period <b>{d.periodLabel}</b> · SLA target {SLA_TARGET}%
              </p>
            </div>
            <div className="toolbar-actions">
              <select className="compact-select" value={d.period} onChange={(e) => d.setPeriod(e.target.value as typeof d.period)} aria-label="Ranking period">
                {[
                  { key: "today", label: "Today" },
                  { key: "7d", label: "7 days" },
                  { key: "month", label: "This month" },
                  { key: "all", label: "All" },
                ].map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
              </select>
              <button className={`btn sm${showEmpty ? " primary" : ""}`} onClick={() => setShowEmpty((v) => !v)}>
                {showEmpty ? "Hide teams with no tickets" : `Show teams with no tickets (${emptyCount})`}
              </button>
            </div>
          </div>

          {!d.loaded ? (
            <Skeleton rows={4} />
          ) : ranking.length === 0 ? (
            <EmptyState title="No ranking yet" hint="Tickets in the current period will appear here." />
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
                    <div><dt>On time</dt><dd>{t.met}</dd></div>
                    <div><dt>Over SLA</dt><dd>{t.breached}</dd></div>
                    <div><dt>MTTR</dt><dd>{formatDurationShort(t.mttrSeconds)}</dd></div>
                    <div><dt>Total</dt><dd>{t.total}</dd></div>
                  </dl>
                  <button className="btn sm" onClick={() => void d.copyTeamWA(t)}>
                    <Icon name="chat" size={14} /> Copy WA recap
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
              <h2>Manage field teams</h2>
              <p>Teams with the same code are merged in the ranking. Deactivate duplicates to clean up the list.</p>
            </div>
            <div className="toolbar-actions">
              <label className="search-box compact">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  name="team-search"
                  autoComplete="off"
                  placeholder="Search team code / name…"
                  value={teamQuery}
                  onChange={(e) => setTeamQuery(e.target.value)}
                />
              </label>
              <select className="compact-select" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} aria-label="Team area filter">
                <option value="">All areas</option>
                {d.areas.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
              </select>
              <label className="check-line">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                Show inactive
              </label>
              {d.canTeam && (
                <button className="btn primary sm" onClick={() => setEditing(newTeam(d.selectedAreaId || areaFilter))}>
                  <Icon name="plus" size={15} /> New team
                </button>
              )}
            </div>
          </div>

          {duplicates.length > 0 && d.canTeam && (
            <div className="cleanup-banner">
              <div>
                <b>{duplicates.length} kode tim duplikat di area yang sama</b>
                <p>
                  {duplicates.map((g) => `${g.code} (${g.items.length})`).join(", ")}. Record duplikat akan dinonaktifkan; tiket tidak berubah. (Kode sama di area berbeda diizinkan untuk vendor all-area.)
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
            <EmptyState title="No registered teams yet" hint="Add a new team or paste a ticket to auto-detect teams." />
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
                        {!active && <span className="pill muted">Inactive</span>}
                        {duplicate && <span className="pill warn">Duplicate</span>}
                      </div>
                      <div className="manage-sub">
                        {areaCode(t)} · {t.members ? `${t.members} members` : "No members yet"}
                      </div>
                    </div>
                    {d.canTeam && (
                      <div className="manage-actions">
                        <button className="btn sm" onClick={() => setEditing({ ...t })}><Icon name="edit" size={14} /> Edit</button>
                        {active ? (
                          <button className="btn sm" onClick={() => d.deactivateTeams([t.id])}><Icon name="close" size={14} /> Deactivate</button>
                        ) : (
                          <button className="btn sm" onClick={() => d.saveTeam({ ...t, isActive: true }, `Team ${teamLabel(t)} reactivated.`)}>
                            <Icon name="check" size={14} /> Activate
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
      isNew ? `Team ${name || code} added.` : `Team ${name || code} updated.`,
    );
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit team">
        <header className="modal-head">
          <div>
            <h3>{isNew ? "New team" : "Edit team"}</h3>
            <p className="modal-sub">The team code links tickets to this team.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>
        <div className="modal-body form-grid">
          <label className="form-label">Team code
            <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Example: JKT-1" autoComplete="off" />
          </label>
          <label className="form-label">Team name
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="A recognizable name" autoComplete="off" />
          </label>
          <label className="form-label">Members
            <input className="field" value={members} onChange={(e) => setMembers(e.target.value)} placeholder="Member / PIC list" autoComplete="off" />
          </label>
          <label className="form-label">Area
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">—</option>
              <option value="all">ALL AREA (semua area)</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name && a.name !== a.code ? `${a.code} — ${a.name}` : a.code}</option>)}
            </select>
          </label>
        </div>
        <footer className="modal-foot">
          <button className="btn sm" onClick={onClose}>Cancel</button>
          <button className="btn primary sm" onClick={submit} disabled={!code.trim()}>Save</button>
        </footer>
      </div>
    </div>
  );
}
