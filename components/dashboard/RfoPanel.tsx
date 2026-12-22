"use client";

import { useMemo } from "react";
import type { Incident } from "@/lib/types";
import { analyzeIncident } from "@/lib/rfoAnalysis";
import { fmtWIB, formatDurationShort } from "@/lib/sla";
import { copyText, useDashboard } from "./DashboardContext";
import { Icon } from "./ui";

const dur = (ms: number) => formatDurationShort(Math.max(0, Math.round(ms / 1000)));

export function RfoPanel({ incident }: { incident: Incident }) {
  const d = useDashboard();
  const a = useMemo(() => analyzeIncident(incident), [incident]);
  if (!a) return null;
  const total = a.stages.reduce((s, x) => s + x.ms, 0) || 1;

  const copy = async () => {
    const ok = await copyText(a.draft);
    d.say(ok ? "Draft RFO disalin." : "Gagal menyalin draft RFO.", !ok);
  };

  return (
    <section className="dd-section rfo-panel" aria-label="Analisis dan draft RFO">
      <h4>Analisis & draft RFO</h4>
      <p className="rfo-verdict">
        <span className={`rfo-badge ${a.overSla ? "is-late" : "is-ok"}`}>{a.overSla ? "Lewat SLA" : "Dalam SLA"}</span>
        <span className="mono">{dur(a.totalMs)}</span>
        <span className="muted">dari {a.slaHours} jam SLA</span>
      </p>
      <p className="rfo-bottleneck">
        Akar masalah: <b>{a.rootCause.label}</b>
        {a.rootCause.evidence && <small className="muted"> · {a.rootCause.evidence}</small>}
      </p>
      {a.bottleneck && (
        <p className="rfo-bottleneck">
          Bottleneck: <b>{a.bottleneck.label}</b> · {dur(a.bottleneck.ms)} ({a.bottleneck.pct.toFixed(0)}%)
        </p>
      )}
      <ul className="rfo-stages">
        {a.stages.filter((s) => s.ms > 0).map((s) => (
          <li key={s.key}>
            <span>{s.label}</span>
            <div className="rfo-bar"><i style={{ width: `${(s.ms / total) * 100}%` }} /></div>
            <b className="mono">{dur(s.ms)}</b>
          </li>
        ))}
      </ul>
      {a.causes.length > 0 && (
        <ul className="dd-list rfo-causes">
          {a.causes.map((c, k) => (
            <li key={k}><b>{c.category}</b>{c.evidence.map((e, j) => <small key={j}>{e}</small>)}</li>
          ))}
        </ul>
      )}
      <details className="rfo-draft">
        <summary>Lihat draft RFO</summary>
        <pre>{a.draft}</pre>
        <button className="btn sm" onClick={() => void copy()}><Icon name="copy" size={14} /> Salin draft RFO</button>
      </details>
      <p className="muted small">Mulai {fmtWIB(a.startAt)} · Link up {fmtWIB(a.stopAt)}</p>
    </section>
  );
}
