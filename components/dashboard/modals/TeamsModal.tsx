"use client";

import { useState } from "react";
import type { Area, Team } from "@/lib/types";
import { newTeamId, teamLabel } from "@/lib/teams";

export function TeamsModal({
  teams,
  areas,
  defaultAreaId,
  onClose,
  onSave,
  onDelete,
}: {
  teams: Team[];
  areas: Area[];
  defaultAreaId: string;
  onClose: () => void;
  onSave: (team: Team, msg: string) => void;
  onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState<Team | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [members, setMembers] = useState("");
  const [areaId, setAreaId] = useState(defaultAreaId);

  function reset() {
    setEditing(null);
    setCode("");
    setName("");
    setMembers("");
    setAreaId(defaultAreaId);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    const now = Date.now();
    onSave(
      {
        id: editing?.id ?? newTeamId(),
        code: c,
        name: name.trim(),
        members: members.trim(),
        areaId,
        area: areas.find((entry) => entry.id === areaId)?.code ?? "",
        isActive: true,
        createdAt: editing?.createdAt ?? now,
        updatedAt: now,
      },
      editing ? `Tim ${c} diperbarui.` : `Tim ${c} ditambahkan.`,
    );
    reset();
  }

  const sorted = [...teams].sort((a, b) => teamLabel(a).localeCompare(teamLabel(b)));

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal modal-lg" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Tim lapangan ({teams.length})</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Kode tim menjadi referensi pada tiket. Mengubah kode tim akan memperbarui referensi tiket terkait.
        </p>

        <div className="form-grid">
          <label>
            <span>Kode tim</span>
            <input
              className="field"
              placeholder="Contoh: JK2-FO3"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <label>
            <span>Nama tim</span>
            <input
              className="field"
              placeholder="Contoh: Tim Fiber 1"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            <span>Anggota</span>
            <input
              className="field"
              placeholder="Nama anggota tim"
              value={members}
              onChange={(e) => setMembers(e.target.value)}
            />
          </label>
          <label>
            <span>Area</span>
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)} required>
              {areas.map((entry) => <option key={entry.id} value={entry.id}>{entry.code}</option>)}
            </select>
          </label>
        </div>

        <div className="modal-foot">
          {editing && (
            <button type="button" className="btn" onClick={reset}>Batal ubah</button>
          )}
          <button type="submit" className="btn primary" disabled={!code.trim()}>
            {editing ? "Simpan perubahan" : "Tambah tim"}
          </button>
        </div>

        <div className="team-list">
          {sorted.length === 0 ? (
            <div className="kpi-empty">Belum ada data tim.</div>
          ) : (
            sorted.map((t) => (
              <div key={t.id} className="team-row">
                <div className="team-row-main">
                  <b title={t.code}>{t.code}</b>
                  <small title={[t.name, t.members, t.area].filter(Boolean).join(" · ")}>
                    {[t.name, t.members, t.area].filter(Boolean).join(" · ") || "Nama/anggota belum diisi"}
                  </small>
                </div>
                <div className="team-row-actions">
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      setEditing(t);
                      setCode(t.code);
                      setName(t.name);
                      setMembers(t.members ?? "");
                      setAreaId(t.areaId || areas.find((entry) => entry.code.toLowerCase() === (t.area || "").toLowerCase())?.id || defaultAreaId);
                    }}
                  >
                    Ubah
                  </button>
                  <button type="button" className="btn sm danger" onClick={() => onDelete(t.id)}>
                    Hapus
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </form>
    </div>
  );
}


