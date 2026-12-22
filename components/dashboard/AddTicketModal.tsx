"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { parseAll } from "@/lib/parser";
import { useDashboard } from "./DashboardContext";
import { Icon } from "./ui";

export function AddTicketModal() {
  const d = useDashboard();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [text, setText] = useState("");
  const [areaId, setAreaId] = useState(d.selectedAreaId);

  useEffect(() => { setAreaId(d.selectedAreaId); }, [d.selectedAreaId]);

  useEffect(() => {
    const shared = searchParams.get("text") || searchParams.get("title");
    if (!shared?.trim()) return;
    setText(shared);
    d.setAddOpen(true);
    router.replace("/");
  }, [searchParams, router, d]);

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

  const splitCodes = (value: string) => String(value ?? "").split(/[,;/|\n]+/).map((s) => s.trim()).filter(Boolean);
  const teamInfo = (code: string) => {
    const c = (code ?? "").trim();
    if (!c || c === "-") return { text: "-", missing: false, code: c };
    const key = c.toLowerCase();
    const match = d.teams.find((t) => t.code.trim().toLowerCase() === key);
    const name = (match?.name ?? "").trim();
    return {
      text: name && name.toLowerCase() !== key ? `${name} (${c})` : c,
      missing: !match,
      code: c,
    };
  };
  const teamDisplay = (code: string) => {
    const codes = splitCodes(code);
    if (!codes.length) return "-";
    return codes.map((c) => teamInfo(c).text).join(", ");
  };
  const missingTeams = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of preview) {
      for (const code of splitCodes(p.tim)) {
        const info = teamInfo(code);
        const key = info.code.trim().toLowerCase();
        if (!info.missing || !key || key === "-" || seen.has(key)) continue;
        seen.add(key);
        out.push(info.code.trim());
      }
    }
    return out;
  }, [preview, d.teams, areaId]);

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
            <p className="modal-sub">Tempel teks notifikasi dari WhatsApp. Periksa hasil parsing sebelum menyimpan.</p>
          </div>
          <button className="icon-btn" onClick={() => d.setAddOpen(false)} aria-label="Tutup"><Icon name="close" size={18} /></button>
        </header>

        <div className="modal-body">
          {(() => {
            const isAll = (a: { id?: string; code?: string; name?: string }) => {
              const id = String(a.id ?? "").trim().toLowerCase();
              const code = String(a.code ?? "").trim().toLowerCase();
              const name = String(a.name ?? "").trim().toLowerCase();
              return id === "all" || code === "all" || code === "all area" || name === "all area" || name === "all" || name === "semua area";
            };
            const areas = d.areas.filter((a) => !isAll(a));
            if (areas.length <= 1) return null;
            return (
              <label className="form-label">Area tiket
                <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                  {areas.map((a) => <option key={a.id} value={a.id}>{a.name && a.name !== a.code ? `${a.code} (${a.name})` : a.code}</option>)}
                </select>
              </label>
            );
          })()}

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
            <span>Pratinjau parsing</span>
            <span className="dim">{preview.length} tiket terdeteksi</span>
          </div>
          {missingTeams.length > 0 && (
            <div className="inline-warn">
              Kode tim belum terdaftar di master Tim: <b>{missingTeams.join(", ")}</b>. Tiket tetap bisa disimpan, tetapi nama tim belum dapat ditampilkan.
            </div>
          )}
          {text.trim() && preview.length === 0 ? (
            <div className="inline-warn">Tidak ada tiket terdeteksi. Periksa format notifikasi.</div>
          ) : preview.length === 0 ? (
            <div className="preview-empty">Tempel teks di atas untuk melihat hasil parsing.</div>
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
                    <span>Device: <b>{p.device}</b></span>
                    <span>PIC: <b>{p.pic}</b></span>
                    {p.tim !== "-" && <span>Tim: <b>{teamDisplay(p.tim)}</b></span>}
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
