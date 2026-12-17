"use client";

import { useEffect, useMemo, useState } from "react";
import { parseAll } from "@/lib/parser";
import { useDashboard } from "./DashboardContext";
import { Icon } from "./ui";

export function AddTicketModal() {
  const d = useDashboard();
  const [text, setText] = useState("");
  const [areaId, setAreaId] = useState(d.selectedAreaId);

  useEffect(() => { setAreaId(d.selectedAreaId); }, [d.selectedAreaId]);

  useEffect(() => {
    if (!d.addOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); d.setAddOpen(false); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [d]);

  const preview = useMemo(() => {
    if (!text.trim()) return [];
    return parseAll(text, Date.now()).map((i) => ({
      id: i.id,
      ticket: i.ticket,
      title: i.title,
      location: i.location,
      device: i.device,
      pic: i.pic,
      tim: i.tim,
      area: areaId.toUpperCase() || "—",
    }));
  }, [text, areaId]);

  async function fromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) return d.say("Clipboard kosong.", true);
      setText(value);
    } catch {
      d.say("Clipboard tidak dapat dibaca. Tempel teks secara manual.", true);
    }
  }

  function save() {
    if (!text.trim() || !preview.length || !areaId) return;
    if (d.ingest(text, areaId)) {
      setText("");
      d.setAddOpen(false);
    }
  }

  if (!d.addOpen) return null;

  return (
    <div className="overlay" onMouseDown={() => d.setAddOpen(false)}>
      <div className="modal-sheet" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Tambah tiket">
        <header className="modal-head">
          <div>
            <h3>Tambah tiket</h3>
            <p className="modal-sub">Tempel notifikasi WhatsApp. Periksa hasil parsing sebelum disimpan.</p>
          </div>
          <button className="icon-btn" onClick={() => d.setAddOpen(false)} aria-label="Tutup"><Icon name="close" size={18} /></button>
        </header>

        <div className="modal-body">
          <label className="form-label">Area tiket
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              {d.areas.map((a) => <option key={a.id} value={a.id}>{a.name && a.name !== a.code ? `${a.code} — ${a.name}` : a.code}</option>)}
              {!d.areas.length && <option value="">Memuat area…</option>}
            </select>
          </label>

          <label className="form-label">Teks notifikasi
            <textarea
              className="field mono paste-area"
              placeholder="Tempel teks tiket dari WhatsApp di sini…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={6}
              autoComplete="off"
            />
          </label>

          <div className="preview-head">
            <span>Preview parsing</span>
            <span className="dim">{preview.length} tiket terdeteksi</span>
          </div>
          {text.trim() && preview.length === 0 ? (
            <div className="inline-warn">Tidak ada tiket yang terbaca. Periksa format notifikasi.</div>
          ) : preview.length === 0 ? (
            <div className="preview-empty">Isi teks di atas untuk melihat hasil parsing.</div>
          ) : (
            <div className="preview-list">
              {preview.map((p) => (
                <div key={p.id} className="preview-row">
                  <div className="preview-top">
                    <span className="mono strong">{p.ticket}</span>
                    <span className="pill teal">{p.area}</span>
                  </div>
                  <div className="preview-title">{p.title || "Tanpa judul"}</div>
                  <div className="preview-meta">
                    <span>Lokasi: <b>{p.location}</b></span>
                    <span>Perangkat: <b>{p.device}</b></span>
                    <span>PIC: <b>{p.pic}</b></span>
                    {p.tim !== "-" && <span>Tim: <b>{p.tim}</b></span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="modal-foot">
          <button className="btn sm" onClick={() => d.setAddOpen(false)}>Batal</button>
          <button className="btn sm" onClick={() => void fromClipboard()}><Icon name="copy" size={15} /> Dari clipboard</button>
          <button className="btn sm primary" onClick={save} disabled={!text.trim() || !preview.length || !areaId}>
            <Icon name="plus" size={15} /> Simpan {preview.length > 1 ? `${preview.length} tiket` : "tiket"}
          </button>
        </footer>
      </div>
    </div>
  );
}
