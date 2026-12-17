"use client";

import { Icon } from "../ui";

export function InstallHelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-help-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h3 id="install-help-title">Pasang TRIDENT JKT</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">Akses lebih cepat dari layar utama, seperti aplikasi.</p>
        <ul style={{ margin: "4px 0 16px", paddingLeft: 18, color: "var(--ink-2)", fontSize: 13, lineHeight: 1.75 }}>
          <li><b>iPhone/iPad:</b> buka di Safari, ketuk <b>Bagikan</b> → <b>Tambahkan ke Layar Utama</b> → <b>Tambah</b>.</li>
          <li><b>Android:</b> di Chrome ketuk menu ⋮ → <b>Instal aplikasi</b> atau <b>Tambahkan ke layar utama</b>.</li>
          <li><b>Desktop:</b> klik ikon instal di bilah alamat, atau menu browser → <b>Instal TRIDENT JKT</b>.</li>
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
