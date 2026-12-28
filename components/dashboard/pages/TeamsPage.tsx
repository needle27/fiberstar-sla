"use client";

import { useMemo, useState } from "react";
import { isJakartaPerformanceTeam, splitTeamCodes, teamLabel } from "@/lib/teams";
import { SLA_TARGET, formatDurationShort, kpiByTeam, resolvedCountsByTeam } from "@/lib/sla";
import type { TeamKpi } from "@/lib/sla";
import type { Incident, Team } from "@/lib/types";
import { useDashboard } from "../DashboardContext";
import { TeamMonitor } from "../TeamMonitor";
import { EmptyState, Icon, Skeleton } from "../ui";
import { useDialog } from "../useDialog";

type Tab = "ranking" | "monitoring" | "kelola";

function newTeam(): Team {
  const ts = Date.now();
  return {
    id: `t-new-${ts.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    code: "",
    name: "",
    members: "",
    area: "",
    isActive: true,
    createdAt: ts,
    updatedAt: ts,
  };
}

function ticketStatus(i: Incident) {
  if (i.isArchived) return "Archived";
  if (i.isResolved) return "Done";
  if (i.isPaused) return "Hold";
  if (i.restoredAt != null) return "Waiting RFO";
  return "Running";
}

type TeamSpotlightKind = "sla" | "productivity" | "combined" | "weak";
type TeamSpotlightEntry = TeamKpi & { completedCount: number; slaSample: number };

function pctText(value: number | null) {
  if (value == null) return "—";
  return `${value.toFixed(value === 100 ? 0 : 1)}%`;
}

function TeamSpotlightCard({
  title, description, kind, entries, emptyText,
}: {
  title: string;
  description: string;
  kind: TeamSpotlightKind;
  entries: TeamSpotlightEntry[];
  emptyText: string;
}) {
  return (
    <article className={`team-spotlight is-${kind}`}>
      <header className="team-spotlight-head">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </header>
      {entries.length ? (
        <ol className="team-spotlight-list">
          {entries.map((team, index) => {
            const status = kind === "weak"
              ? team.pct != null && team.pct < SLA_TARGET ? "Di bawah target" : "Target tercapai"
              : kind === "combined" ? "Target tercapai" : "";
            const primary = kind === "sla"
              ? pctText(team.pct)
              : `${team.completedCount.toLocaleString("id-ID")} selesai`;
            return (
              <li className="team-spotlight-row" key={team.code}>
                <span className="team-spotlight-rank">{index + 1}</span>
                <div className="team-spotlight-main">
                  <div className="team-spotlight-name">
                    <b>{team.team}</b>
                    <span>{team.code}</span>
                  </div>
                  <div className="team-spotlight-details">
                    {kind === "sla"
                      ? `Selesai ${team.completedCount.toLocaleString("id-ID")} · Over SLA ${team.breached.toLocaleString("id-ID")} · MTTR ${formatDurationShort(team.mttrSeconds)}`
                      : `SLA ${pctText(team.pct)} · Over SLA ${team.breached.toLocaleString("id-ID")} · MTTR ${formatDurationShort(team.mttrSeconds)}`}
                  </div>
                  <div className="team-spotlight-sample">
                    Sampel SLA {team.slaSample.toLocaleString("id-ID")}
                    {team.slaSample > 0 && team.slaSample < 5 && <b>Data terbatas</b>}
                  </div>
                </div>
                <strong className="team-spotlight-value">
                  {primary}
                  {status && <span className={`team-spotlight-status${status === "Target tercapai" ? " is-target" : ""}`}>{status}</span>}
                </strong>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="team-spotlight-empty">{emptyText}</p>
      )}
    </article>
  );
}

export function TeamsPage() {
  const d = useDashboard();
  const [tab, setTab] = useState<Tab>("ranking");
  const [showEmpty, setShowEmpty] = useState(false);
  const [editing, setEditing] = useState<Team | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [teamQuery, setTeamQuery] = useState("");
  const [expandedTeamCode, setExpandedTeamCode] = useState<string | null>(null);

  const ticketsByTeam = useMemo(() => {
    const grouped = new Map<string, Incident[]>();
    for (const ticket of d.periodItems) {
      for (const code of splitTeamCodes(ticket.tim)) {
        const key = code.toLowerCase();
        const tickets = grouped.get(key) ?? [];
        tickets.push(ticket);
        grouped.set(key, tickets);
      }
    }
    for (const tickets of grouped.values()) tickets.sort((a, b) => b.openedAt - a.openedAt);
    return grouped;
  }, [d.periodItems]);

  const ranking = useMemo(
    () => d.kTeams.filter((t) => showEmpty || t.total > 0),
    [d.kTeams, showEmpty],
  );
  const emptyCount = d.kTeams.filter((t) => t.total === 0).length;

  const teamSpotlights = useMemo(() => {
    const completedByTeam = resolvedCountsByTeam(d.items, d.period, d.now);
    const teamsByCode = new Map<string, Team>(d.teams.map((team) => [team.code.trim().toLowerCase(), team] as const));
    for (const code of completedByTeam.keys()) {
      if (!teamsByCode.has(code)) {
        teamsByCode.set(code, { id: `derived-${code}`, code, name: "", isActive: true, createdAt: 0, updatedAt: 0 });
      }
    }
    const periodTeamKpis = kpiByTeam(d.periodItems, d.now, [...teamsByCode.values()]);
    const candidates: TeamSpotlightEntry[] = periodTeamKpis
      .filter((team) => isJakartaPerformanceTeam(team.code, team.team))
      .map((team) => ({
        ...team,
        completedCount: completedByTeam.get(team.code.toLowerCase()) ?? 0,
        slaSample: team.met + team.breached,
      }));
    const withSla = candidates.filter((team) => team.pct != null);
    const compareSlaDesc = (a: TeamSpotlightEntry, b: TeamSpotlightEntry) => (b.pct ?? -1) - (a.pct ?? -1);
    const compareMttrAsc = (a: TeamSpotlightEntry, b: TeamSpotlightEntry) => {
      const aMttr = a.mttrSeconds ?? Number.POSITIVE_INFINITY;
      const bMttr = b.mttrSeconds ?? Number.POSITIVE_INFINITY;
      return aMttr === bMttr ? 0 : aMttr - bMttr;
    };
    const compareMttrDesc = (a: TeamSpotlightEntry, b: TeamSpotlightEntry) => {
      const aMttr = a.mttrSeconds ?? -1;
      const bMttr = b.mttrSeconds ?? -1;
      return bMttr - aMttr;
    };
    const compareCode = (a: TeamSpotlightEntry, b: TeamSpotlightEntry) => a.code.localeCompare(b.code);

    return {
      sla: [...withSla]
        .sort((a, b) => compareSlaDesc(a, b) || b.met - a.met || compareMttrAsc(a, b) || compareCode(a, b))
        .slice(0, 3),
      productivity: candidates
        .filter((team) => team.completedCount > 0)
        .sort((a, b) => b.completedCount - a.completedCount || compareSlaDesc(a, b) || compareMttrAsc(a, b) || compareCode(a, b))
        .slice(0, 3),
      combined: withSla
        .filter((team) => team.pct != null && team.pct >= SLA_TARGET && team.completedCount > 0)
        .sort((a, b) => b.completedCount - a.completedCount || compareSlaDesc(a, b) || compareMttrAsc(a, b) || compareCode(a, b))
        .slice(0, 3),
      weak: [...withSla]
        .sort((a, b) => {
          const aBelowTarget = (a.pct ?? 101) < SLA_TARGET ? 0 : 1;
          const bBelowTarget = (b.pct ?? 101) < SLA_TARGET ? 0 : 1;
          return aBelowTarget - bBelowTarget
            || a.completedCount - b.completedCount
            || (a.pct ?? 101) - (b.pct ?? 101)
            || b.breached - a.breached
            || compareMttrDesc(a, b)
            || compareCode(a, b);
        })
        .slice(0, 3),
    };
  }, [d.items, d.now, d.period, d.periodItems, d.teams]);

  const managed = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    // Duplikat yang bermasalah = kode sama (tim global, tidak terkait area).
    const byCode = new Map<string, Team>();
    for (const t of d.teams) {
      const code = t.code.trim().toLowerCase();
      if (!code) continue;
      const prev = byCode.get(code);
      if (!prev || t.updatedAt > prev.updatedAt) byCode.set(code, t);
    }
    const latest = new Set([...byCode.values()].map((t) => t.id));
    return d.teams
      .filter((t) => showInactive || t.isActive !== false)
      .filter((t) => !q || [t.code, t.name, t.members ?? "", teamLabel(t)].some((v) => v.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.isActive !== false) - Number(a.isActive !== false) || teamLabel(a).localeCompare(teamLabel(b)))
      .map((t) => ({ team: t, duplicate: !latest.has(t.id) }));
  }, [d.teams, showInactive, teamQuery]);

  const duplicates = useMemo(() => {
    const groups = new Map<string, Team[]>();
    for (const t of d.teams) {
      const code = t.code.trim().toLowerCase();
      if (!code) continue;
      const g = groups.get(code) ?? [];
      g.push(t);
      groups.set(code, g);
    }
    const out: { code: string; items: Team[] }[] = [];
    for (const items of groups.values()) {
      if (items.length < 2) continue;
      const keep = [...items].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      out.push({ code: keep.code, items: items.filter((t) => t.id !== keep.id) });
    }
    return out;
  }, [d.teams]);



  return (
    <div className="page teams-page">
      <div className="tabs" role="tablist" aria-label="Halaman tim">
        <button role="tab" aria-selected={tab === "ranking"} className={`tab${tab === "ranking" ? " on" : ""}`} onClick={() => setTab("ranking")}>
          Ranking
        </button>
        <button role="tab" aria-selected={tab === "monitoring"} className={`tab${tab === "monitoring" ? " on" : ""}`} onClick={() => setTab("monitoring")}>
          Monitoring
        </button>
        <button role="tab" aria-selected={tab === "kelola"} className={`tab${tab === "kelola" ? " on" : ""}`} onClick={() => setTab("kelola")}>
          Kelola tim
          {duplicates.length > 0 && <span className="tab-alert" title="Kode tim duplikat ditemukan" />}
        </button>
      </div>

      {tab === "monitoring" ? (
        <TeamMonitor />
      ) : tab === "ranking" ? (
        <>
          <div className="section-toolbar">
            <div>
              <h2>Ranking performa tim</h2>
              <p>
                Berdasarkan tiket yang dibuka pada periode <b>{d.periodLabel}</b> · target SLA {SLA_TARGET}%.
              </p>
            </div>
            <div className="toolbar-actions">
              <select className="compact-select" value={d.period} onChange={(e) => d.setPeriod(e.target.value as typeof d.period)} aria-label="Periode ranking">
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

          {d.loaded && (
            <section className="team-spotlights" aria-label="Sorotan performa tim JKT dan JK">
              <TeamSpotlightCard
                title="3 SLA terbaik"
                description="Persentase SLA tertinggi pada tiket yang dibuka dalam periode."
                kind="sla"
                entries={teamSpotlights.sla}
                emptyText="Belum ada sampel SLA tim JKT/JK pada periode ini."
              />
              <TeamSpotlightCard
                title="3 paling produktif"
                description="Jumlah tiket done terbanyak pada periode."
                kind="productivity"
                entries={teamSpotlights.productivity}
                emptyText="Belum ada tiket selesai tim JKT/JK pada periode ini."
              />
              <TeamSpotlightCard
                title="3 gabungan terbaik"
                description="SLA minimal 95%, lalu tiket selesai terbanyak."
                kind="combined"
                entries={teamSpotlights.combined}
                emptyText="Belum ada tim yang mencapai SLA 95% dan menyelesaikan tiket pada periode ini."
              />
              <TeamSpotlightCard
                title="3 kinerja terlemah"
                description="Tim di bawah target didahulukan, lalu tiket selesai paling sedikit."
                kind="weak"
                entries={teamSpotlights.weak}
                emptyText="Belum ada sampel SLA tim JKT/JK pada periode ini."
              />
              <p className="team-spotlights-note">
                SLA memakai tanggal tiket dibuka; produktivitas memakai tanggal done. Tiket multi-tim dihitung pada setiap tim, tiket arsip tetap dihitung, dan tiket done tanpa tanggal selesai dikecualikan.
              </p>
            </section>
          )}

          {!d.loaded ? (
            <Skeleton rows={4} />
          ) : ranking.length === 0 ? (
            <EmptyState title="Belum ada ranking" hint="Tiket pada periode ini akan tampil di sini." />
          ) : (
            <div className="rank-grid">
              {ranking.map((t, index) => {
                const tickets = ticketsByTeam.get(t.code.toLowerCase()) ?? [];
                const expanded = expandedTeamCode?.toLowerCase() === t.code.toLowerCase();
                const ticketListId = `team-ticket-list-${index}`;
                return (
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
                    <button
                      className="btn sm rank-ticket-toggle"
                      aria-expanded={expanded}
                      aria-controls={ticketListId}
                      onClick={() => setExpandedTeamCode(expanded ? null : t.code)}
                    >
                      <span>{expanded ? "Sembunyikan tiket" : "Lihat tiket yang ditangani"}</span>
                      <b>{tickets.length}</b>
                    </button>
                    {expanded && (
                      <section className="rank-ticket-panel" id={ticketListId} aria-label={`Tiket yang ditangani ${t.team}`}>
                        <div className="rank-ticket-panel-head">
                          <b>Tiket periode {d.periodLabel.toLowerCase()}</b>
                          <span>{tickets.length}</span>
                        </div>
                        {tickets.length === 0 ? (
                          <p className="rank-ticket-empty">Tidak ada tiket untuk tim ini pada periode yang dipilih.</p>
                        ) : (
                          <ul className="rank-ticket-list">
                            {tickets.map((ticket) => (
                              <li key={ticket.id}>
                                <button className="rank-ticket-row" onClick={() => d.setDetailId(ticket.id)}>
                                  <span className="rank-ticket-main">
                                    <b>{ticket.title || ticket.location || "—"}</b>
                                    <small>{ticket.ticket || "Tanpa nomor tiket"} · {new Date(ticket.openedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</small>
                                  </span>
                                  <span className={`rank-ticket-status status-${ticketStatus(ticket).toLowerCase().replace(/\s+/g, "-")}`}>{ticketStatus(ticket)}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    )}
                    <button className="btn sm" onClick={() => void d.copyTeamWA(t)}>
                      <Icon name="chat" size={14} /> Salin rekap WA
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="section-toolbar">
            <div>
              <h2>Kelola tim lapangan</h2>
              <p>Tim bersifat global (tidak terikat area). Kode tim menjadi acuan tiket.</p>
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

              <label className="check-line">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
                Tampilkan nonaktif
              </label>
              {d.canTeam && (
                <button className="btn primary sm" onClick={() => setEditing(newTeam())}>
                  <Icon name="plus" size={15} /> Tim baru
                </button>
              )}
            </div>
          </div>

          {duplicates.length > 0 && d.canTeam && (
            <div className="cleanup-banner">
              <div>
                <b>{duplicates.length} kode tim duplikat</b>
                <p>
                  {duplicates.map((g) => `${g.code} (${g.items.length})`).join(", ")}. Data duplikat akan dinonaktifkan. Tiket tidak berubah.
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
            <EmptyState title="Belum ada tim terdaftar" hint="Tambah tim baru atau tempel tiket untuk mendeteksi tim secara otomatis." />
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
                        {t.members ? `Anggota: ${t.members}` : "Belum ada anggota"}
                      </div>
                    </div>
                    {d.canTeam && (
                      <div className="manage-actions">
                        <button className="btn sm" onClick={() => setEditing({ ...t })}><Icon name="edit" size={14} /> Edit</button>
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
          onClose={() => setEditing(null)}
          onSave={(next, msg) => { d.saveTeam(next, msg); setEditing(null); }}
        />
      )}
    </div>
  );
}

function TeamEditor({
  team, isNew, onClose, onSave,
}: {
  team: Team;
  isNew: boolean;
  onClose: () => void;
  onSave: (team: Team, msg: string) => void;
}) {
  const [code, setCode] = useState(team.code);
  const [name, setName] = useState(team.name);
  const [members, setMembers] = useState(team.members ?? "");
  const { ref, titleId } = useDialog<HTMLDivElement>(onClose);


  function submit() {
    if (!code.trim()) return;
    onSave(
      { ...team, code: code.trim().toUpperCase(), name: name.trim(), members, areaId: undefined, area: "" },
      isNew ? `Tim ${name || code} ditambahkan.` : `Tim ${name || code} diperbarui.`,
    );
  }

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div ref={ref} className="modal-sheet narrow" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="modal-head">
          <div>
            <h3 id={titleId}>{isNew ? "Tim baru" : "Edit tim"}</h3>
            <p className="modal-sub">Kode tim menghubungkan tiket dengan tim ini.</p>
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

        </div>
        <footer className="modal-foot">
          <button className="btn sm" onClick={onClose}>Batal</button>
          <button className="btn primary sm" onClick={submit} disabled={!code.trim()}>Simpan</button>
        </footer>
      </div>
    </div>
  );
}
