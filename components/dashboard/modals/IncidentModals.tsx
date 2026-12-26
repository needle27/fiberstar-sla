"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Area, CompletionDetails, Incident, Team } from "@/lib/types";
import { activeTeams, teamLabel } from "@/lib/teams";
import { fromWibInputValue, toWibInputValue, totalPausedSec } from "@/lib/sla";
import { useDialog } from "../useDialog";

const HOLD_PRESETS = [
  "Menunggu akses gedung",
  "Menunggu pelanggan",
  "Gangguan PLN / cuaca",
  "Menunggu izin site / security",
  "Menunggu material / tim pendukung",
];

export function HoldModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const { ref, titleId } = useDialog<HTMLDivElement>(onClose, mounted);
  if (!mounted) return null;
  return createPortal(
    <div className="modal-bg" onClick={onClose}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id={titleId}>Hold tiket · {incident.ticket}</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">Isi alasan hold untuk riwayat SLA.</p>
        <div className="chips">
          {HOLD_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              className={`chip ${reason === p ? "on" : ""}`}
              onClick={() => setReason(p)}
            >
              {p}
            </button>
          ))}
        </div>
        <input
          className="field"
          placeholder="Atau isi alasan lain…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button type="button" className="btn primary" onClick={() => onConfirm(reason)}>Mulai hold</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function DoneModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: (details: CompletionDetails) => void;
}) {
  const initialHold = Math.round(totalPausedSec(incident, Date.now()) / 60);
  const [rfo, setRfo] = useState("");
  const [action, setAction] = useState("");
  const [totalHold, setTotalHold] = useState(initialHold > 0 ? String(initialHold) : "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const { ref, titleId } = useDialog<HTMLFormElement>(onClose, mounted);
  if (!mounted) return null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const cleanRfo = rfo.trim();
    const cleanAction = action.trim();
    const cleanReason = reason.trim();
    if (!cleanRfo) return setError("RFO wajib diisi.");
    if (!cleanAction) return setError("ACTION wajib diisi.");
    if (!cleanReason) return setError("Alasan wajib diisi.");
    let holdMinutes: number | null = null;
    if (totalHold.trim()) {
      const parsed = Number(totalHold.replace(",", "."));
      if (!Number.isFinite(parsed) || parsed < 0) return setError("Total Hold harus berupa angka menit yang valid.");
      holdMinutes = parsed;
    }
    setError("");
    onConfirm({ rfo: cleanRfo, action: cleanAction, reason: cleanReason, totalHoldMinutes: holdMinutes });
  }

  return createPortal(
    <div className="modal-bg" onClick={onClose}>
      <form ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <div className="modal-head">
          <h3 id={titleId}>Done tiket · {incident.ticket}</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">Isi laporan penyelesaian sebelum tiket ditandai Done.</p>
        <div className="form-grid">
          <label className="full">
            <span>RFO</span>
            <textarea className="field" rows={2} placeholder="Root cause / penyebab gangguan" value={rfo} onChange={(e) => setRfo(e.target.value)} />
          </label>
          <label className="full">
            <span>ACTION</span>
            <textarea className="field" rows={2} placeholder="Tindakan perbaikan yang dilakukan" value={action} onChange={(e) => setAction(e.target.value)} />
          </label>
          <label className="full">
            <span>Total Hold (menit, jika ada)</span>
            <input type="number" min="0" step="1" inputMode="numeric" className="field" placeholder="Kosongkan jika tidak ada hold" value={totalHold} onChange={(e) => setTotalHold(e.target.value)} />
          </label>
          <label className="full">
            <span>Alasan</span>
            <textarea className="field" rows={2} placeholder="Alasan / keterangan penyelesaian" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
        {error && <p className="err" role="alert">{error}</p>}
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button type="submit" className="btn primary">Tandai Done</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export function EditModal({
  incident,
  teams,
  areas,
  canReassignArea,
  onClose,
  onSave,
}: {
  incident: Incident;
  teams: Team[];
  areas: Area[];
  canReassignArea: boolean;
  onClose: () => void;
  onSave: (updated: Incident) => void;
}) {
  const { ref, titleId } = useDialog<HTMLFormElement>(onClose);
  const [title, setTitle] = useState(incident.title);
  const [tim, setTim] = useState(incident.tim === "-" ? "" : incident.tim);
  const [pic, setPic] = useState(incident.pic === "-" ? "" : incident.pic);
  const [location, setLocation] = useState(incident.location === "-" ? "" : incident.location);
  const [device, setDevice] = useState(incident.device === "-" ? "" : incident.device);
  const [portPon, setPortPon] = useState(incident.portPon === "-" ? "" : incident.portPon);
  const [slaHours, setSlaHours] = useState(String(incident.slaHours));
  const [openWib, setOpenWib] = useState(() => toWibInputValue(incident.openedAt));
  const [isResolved, setIsResolved] = useState(incident.isResolved);
  const [closeWib, setCloseWib] = useState(() => toWibInputValue(incident.resolvedAt ?? Date.now()));
  const [holdMins, setHoldMins] = useState(() => String(Math.round(totalPausedSec(incident, Date.now()) / 60)));
  const [notes, setNotes] = useState(incident.notes ?? "");
  const [areaId, setAreaId] = useState(incident.areaId || "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsedOpen = fromWibInputValue(openWib);
    const parsedClose = isResolved ? fromWibInputValue(closeWib) : null;
    const parsedSla = parseFloat(slaHours);
    const parsedHold = parseFloat(holdMins);
    const validSla = Number.isFinite(parsedSla) && parsedSla > 0 && parsedSla <= 168 ? parsedSla : incident.slaHours;
    const validHoldSec = Number.isFinite(parsedHold) && parsedHold >= 0 ? Math.round(parsedHold * 60) : Math.round(totalPausedSec(incident, Date.now()));
    const openChanged = parsedOpen !== null && Math.abs(parsedOpen - incident.openedAt) >= 60_000;
    const nextOpen = openChanged && parsedOpen !== null ? parsedOpen : incident.openedAt;
    // Isian "Total Hold" sudah termasuk sesi Hold yang berjalan; sesi baru dimulai dari sekarang
    // agar waktunya tidak terhitung dua kali.
    const endedAt = Date.now();
    onSave({
      ...incident,
      areaId: canReassignArea ? areaId : incident.areaId,
      title: title.trim() || incident.title,
      tim: (() => { const parts = tim.split(/[,;/|\n]+/).map((s)=>s.trim()).filter(Boolean); const seen=new Set<string>(); const out:string[]=[]; for(const p of parts){const k=p.toLowerCase(); if(!p||p==='-'||seen.has(k)) continue; seen.add(k); out.push(p);} return out.length ? out.join(', ') : '-'; })(),
      pic: pic.trim() || "-",
      location: location.trim() || "-",
      device: device.trim() || "-",
      portPon: portPon.trim() || "-",
      slaHours: validSla,
      openedAt: nextOpen,
      openTimeSource: openChanged ? "Manual" : incident.openTimeSource,
      pausedSeconds: validHoldSec,
      isResolved,
      resolvedAt: isResolved ? Math.max(parsedClose ?? incident.resolvedAt ?? Date.now(), nextOpen) : null,
      restoredAt: isResolved ? null : incident.restoredAt ?? null,
      status: isResolved ? "CLOSED" : incident.status === "CLOSED" || incident.status === "DONE" ? "DOWN" : incident.status,
      isPaused: isResolved ? false : incident.isPaused,
      pauseStartedAt: isResolved || !incident.isPaused ? null : endedAt,
      holdReason: isResolved ? "" : incident.holdReason,
      holdHistory: isResolved
        ? (incident.holdHistory ?? []).map((h) => (h.endedAt == null ? { ...h, endedAt } : h))
        : incident.holdHistory,
      notes: notes.trim(),
    });
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form ref={ref} className="modal modal-lg" role="dialog" aria-modal="true" aria-labelledby={titleId} onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id={titleId}>Edit tiket · {incident.ticket}</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <div className="form-grid">
          {(() => {
            const isAll = (area: { id?: string; code?: string; name?: string }) => {
              const id = String(area.id ?? "").trim().toLowerCase();
              const code = String(area.code ?? "").trim().toLowerCase();
              const name = String(area.name ?? "").trim().toLowerCase();
              return id === "all" || code === "all" || code === "all area" || name === "all area" || name === "all" || name === "semua area";
            };
            const visibleAreas = areas.filter((area) => !isAll(area));
            if (visibleAreas.length <= 1 && !canReassignArea) return null;
            return (
              <label>
                <span>Area tiket</span>
                {canReassignArea && visibleAreas.length > 1 ? (
                  <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)} required>
                    <option value="">Pilih area</option>
                    {visibleAreas.map((area) => <option key={area.id} value={area.id}>{area.code}</option>)}
                  </select>
                ) : <input className="field" value={visibleAreas.find((area) => area.id === incident.areaId)?.code ?? visibleAreas[0]?.code ?? "Belum dipetakan"} readOnly />}
              </label>
            );
          })()}
          <label className="full">
            <span>Judul / lokasi</span>
            <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="full">
            <span>Kode tim</span>
            <input
              className="field"
              list="team-options"
              placeholder="Pilih atau ketik kode tim, pisahkan dengan koma"
              value={tim}
              onChange={(e) => setTim(e.target.value)}
            />
            <datalist id="team-options">
              {activeTeams(teams).map((t) => (
                <option key={t.id} value={t.code}>{teamLabel(t)}</option>
              ))}
            </datalist>
            <small className="muted">Bisa lebih dari satu tim. Contoh: <span className="mono">JK1-FO1, JK2-FO3</span></small>
          </label>
          <label>
            <span>PIC</span>
            <input className="field" value={pic} onChange={(e) => setPic(e.target.value)} />
          </label>
          <label>
            <span>Lokasi</span>
            <input className="field" value={location} onChange={(e) => setLocation(e.target.value)} />
          </label>
          <label>
            <span>Device / OLT</span>
            <input className="field" value={device} onChange={(e) => setDevice(e.target.value)} />
          </label>
          <label>
            <span>Port / PON</span>
            <input className="field" value={portPon} onChange={(e) => setPortPon(e.target.value)} />
          </label>
          <label>
            <span>Waktu buka (WIB)</span>
            <input type="datetime-local" className="field" value={openWib} onChange={(e) => setOpenWib(e.target.value)} />
          </label>
          <label>
            <span>Target SLA (jam)</span>
            <input type="number" step="0.5" min="0.5" max="168" className="field" value={slaHours} onChange={(e) => setSlaHours(e.target.value)} />
          </label>
          <label>
            <span>Total hold (menit)</span>
            <input type="number" min="0" max="10080" className="field" value={holdMins} onChange={(e) => setHoldMins(e.target.value)} />
          </label>
          <label>
            <span>Status tiket</span>
            <div className="seg" role="group" aria-label="Status tiket">
              <button type="button" className={`seg-btn${!isResolved ? " on" : ""}`} aria-pressed={!isResolved} onClick={() => setIsResolved(false)}>Running</button>
              <button type="button" className={`seg-btn${isResolved ? " on" : ""}`} aria-pressed={isResolved} onClick={() => setIsResolved(true)}>Done</button>
            </div>
          </label>
          {isResolved && (
            <label className="full">
              <span>Waktu done (WIB)</span>
              <input type="datetime-local" className="field" value={closeWib} onChange={(e) => setCloseWib(e.target.value)} />
            </label>
          )}
          <label className="full">
            <span>Catatan PIC</span>
            <textarea className="field" rows={3} placeholder="Koordinasi, akses, kendala…" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button type="submit" className="btn primary">Simpan perubahan</button>
        </div>
      </form>
    </div>
  );
}

export function ConfirmArchiveModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { ref, titleId } = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id={titleId}>Arsipkan tiket {incident.ticket}?</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Tiket akan disembunyikan dari daftar aktif. Riwayat perubahan dan KPI tetap tersimpan.
        </p>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn danger" onClick={onConfirm}>Arsipkan tiket</button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDeleteModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { ref, titleId } = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div ref={ref} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 id={titleId}>Hapus tiket {incident.ticket} secara permanen?</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Tiket beserta riwayatnya akan dihapus permanen dan tidak lagi dihitung dalam KPI. Tindakan ini tidak dapat dibatalkan.
        </p>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn danger" onClick={onConfirm}>Hapus permanen</button>
        </div>
      </div>
    </div>
  );
}
