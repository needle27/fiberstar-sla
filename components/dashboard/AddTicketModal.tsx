"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { isAllAreaPlaceholder } from "@/lib/areas";
import { parseAll } from "@/lib/parser";
import { formatTeamDisplay, splitTeamCodes } from "@/lib/teams";
import { useDashboard, useOverlay } from "./DashboardContext";
import { Icon } from "./ui";
import { useDialog } from "./useDialog";

export function AddTicketModal() {
  const d = useDashboard();
  const o = useOverlay();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [text, setText] = useState("");
  const [areaId, setAreaId] = useState(d.selectedAreaId);

  useEffect(() => { setAreaId(d.selectedAreaId); }, [d.selectedAreaId]);

  useEffect(() => {
    const shared = searchParams.get("text") || searchParams.get("title");
    if (!shared?.trim()) return;
    setText(shared);
    o.setAddOpen(true);
    router.replace("/");
  }, [searchParams, router, o.setAddOpen]);

  const { titleId, dialogProps } = useDialog(() => o.setAddOpen(false), {
    open: o.addOpen,
    lightDismiss: !text.trim(),
  });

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

  const missingTeams = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of preview) {
      for (const code of splitTeamCodes(p.tim)) {
        const key = code.toLowerCase();
        if (d.teamMap.has(key) || seen.has(key)) continue;
        seen.add(key);
        out.push(code);
      }
    }
    return out;
  }, [preview, d.teamMap]);

  const visibleAreas = useMemo(() => d.areas.filter((a) => !isAllAreaPlaceholder(a)), [d.areas]);

  async function fromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) return o.say("Clipboard kosong.", true);
      setText(value);
    } catch {
      o.say("Clipboard tidak dapat dibaca. Tempel teks secara manual.", true);
    }
  }

  function save() {
    if (!text.trim() || !preview.length || !areaId) return;
    if (d.ingest(text, areaId)) {
      setText("");
      o.setAddOpen(false);
    }
  }

  if (!o.addOpen) return null;

  return (
    <dialog {...dialogProps} className="modal-dialog">
      <header className="modal-head">
        <div>
          <h3 id={titleId}>Tambah tiket</h3>
          <p className="modal-sub">Tempel teks notifikasi dari WhatsApp. Periksa hasil parsing sebelum menyimpan.</p>
        </div>
        <button type="button" className="icon-btn" onClick={() => o.setAddOpen(false)} aria-label="Tutup"><Icon name="close" size={18} /></button>
      </header>

      <div className="modal-body">
        {visibleAreas.length > 1 && (
          <label className="form-label">Area tiket
            <select className="field" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              {visibleAreas.map((a) => <option key={a.id} value={a.id}>{a.name && a.name !== a.code ? `${a.code} (${a.name})` : a.code}</option>)}
            </select>
          </label>
        )}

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
                  {p.tim !== "-" && <span>Tim: <b>{formatTeamDisplay(p.tim, d.teamMap)}</b></span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <footer className="modal-foot">
        <button type="button" className="btn sm" onClick={() => o.setAddOpen(false)}>Batal</button>
        <button type="button" className="btn sm" onClick={() => void fromClipboard()}><Icon name="copy" size={15} /> Dari clipboard</button>
        <button type="button" className="btn sm primary" onClick={save} disabled={!text.trim() || !preview.length || !areaId}>
          <Icon name="plus" size={15} /> Simpan {preview.length > 1 ? `${preview.length} tiket` : "tiket"}
        </button>
      </footer>
    </dialog>
  );
}
