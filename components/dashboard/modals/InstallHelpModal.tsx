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
          <h3 id="install-help-title">Install TRIDENT JKT</h3>
          <button className="modal-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <p className="modal-sub">Faster access from the home screen, like a native app.</p>
        <ul style={{ margin: "4px 0 16px", paddingLeft: 18, color: "var(--ink-2)", fontSize: 13, lineHeight: 1.75 }}>
          <li><b>iPhone/iPad:</b> open in Safari, tap <b>Share</b> → <b>Add to Home Screen</b> → <b>Add</b>.</li>
          <li><b>Android:</b> in Chrome, tap the ⋮ menu → <b>Install app</b> or <b>Add to Home screen</b>.</li>
          <li><b>Desktop:</b> click the install icon in the address bar, or the browser menu → <b>Install TRIDENT JKT</b>.</li>
        </ul>
        <div className="modal-foot">
          <button type="button" className="btn primary" onClick={onClose}>
            <Icon name="check" size={15} /> Got it
          </button>
        </div>
      </div>
    </div>
  );
}
