"use client";

import { Icon } from "../ui";
import { useDialog } from "../useDialog";

export function InstallHelpModal({ onClose }: { onClose: () => void }) {
  const { ref, titleId } = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div
        ref={ref}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id={titleId}>Pasang TRIDENT JKT</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">Akses lebih cepat dari layar utama, seperti aplikasi native.</p>
        <ul style={{ margin: "4px 0 16px", paddingLeft: 18, color: "var(--ink-2)", fontSize: 13, lineHeight: 1.75 }}>
          <li><b>iPhone/iPad:</b> buka di Safari, ketuk <b>Share</b>, pilih <b>Add to Home Screen</b>, lalu ketuk <b>Add</b>.</li>
          <li><b>Android:</b> di Chrome, ketuk menu ⋮, lalu pilih <b>Install app</b> atau <b>Add to Home screen</b>.</li>
          <li><b>Desktop:</b> klik ikon install di address bar, atau pilih <b>Install TRIDENT JKT</b> dari menu browser.</li>
        </ul>
        <div className="modal-foot">
          <button type="button" className="btn primary" onClick={onClose}>
            <Icon name="check" size={15} /> Mengerti
          </button>
        </div>
      </div>
    </div>
  );
}
