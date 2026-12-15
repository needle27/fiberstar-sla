"use client";

import type { Incident } from "@/lib/types";
import {
  badge, countdown, elapsedLabel, fmtWIB, formatDurationShort, isLate,
  progress, signedRemaining, toMapsLink, toWaLink, tone, totalPausedSec,
} from "@/lib/sla";
import { useLiveNow } from "./useLiveNow";

type ItemActions = {
  i: Incident;
  expanded: boolean;
  onExpand: () => void;
  onPause: () => void;
  onResolve: () => void;
  onArchive: () => void;
  onCopyWA: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

const OPEN_SRC_EN: Record<string, string> = {
  "Open Date/Time": "Tanggal/jam buka",
  "Log Awal": "Catatan awal",
  "ID Tiket": "Ticket ID",
  "Waktu Paste": "Waktu input",
  Manual: "Manual",
};
const kindLabel = (k: string) => (k === "TIKET" ? "TIKET" : k);

function DetailBody({ i }: { i: Incident }) {
  const mapsUrl = toMapsLink(i.address, i.location);
  const waUrl = toWaLink(i.contact);
  return (
    <div className="detail">
      <div><b>Port/PON:</b> {i.portPon}</div>
      {i.crt && <div><b>CRT:</b> {i.crt}</div>}
      {i.contact && (
        <div>
          <b>Kontak:</b> {i.contact}{" "}
          {waUrl && (
            <a className="ext-link" href={waUrl} target="_blank" rel="noreferrer">
              Chat WA ↗
            </a>
          )}
        </div>
      )}
      {i.address && (
        <div className="addr">
          {i.address}{" "}
          {mapsUrl && (
            <a className="ext-link" href={mapsUrl} target="_blank" rel="noreferrer">
              Google Maps ↗
            </a>
          )}
        </div>
      )}
      {!i.address && mapsUrl && (
        <div>
          <a className="ext-link" href={mapsUrl} target="_blank" rel="noreferrer">
            Find location on Google Maps ↗
          </a>
        </div>
      )}
      {i.notes && (
        <div className="note-box">
          <b>Catatan PIC:</b> {i.notes}
        </div>
      )}
      <div className="addr">Sumber waktu buka: {OPEN_SRC_EN[i.openTimeSource] ?? i.openTimeSource} · SLA {i.slaHours} jam</div>
      {(i.createdByName || i.updatedByName) && (
        <div className="addr">
          Diinput oleh <b>{i.createdByName ?? "Tidak diketahui"}</b>
          {i.updatedByName && <> · Terakhir diubah oleh <b>{i.updatedByName}</b></>}
        </div>
      )}
      {i.activity && i.activity.length > 0 && (
        <>
          <h4>Riwayat perubahan ({i.activity.length})</h4>
          <ul>
            {[...i.activity].reverse().map((entry) => (
              <li key={entry.id}>{fmtWIB(entry.at)} · <b>{entry.actorName}</b> · {entry.summary}</li>
            ))}
          </ul>
        </>
      )}
      {i.holdHistory && i.holdHistory.length > 0 && (
        <>
          <h4>Riwayat penahanan ({i.holdHistory.length})</h4>
          <ul>
            {i.holdHistory.map((h, k) => (
              <li key={k}>
                {fmtWIB(h.startedAt)} – {h.endedAt ? fmtWIB(h.endedAt) : "now"}: {h.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      {i.complaints.length > 0 && (
        <>
          <h4>Keluhan ({i.complaints.length})</h4>
          <ul>{i.complaints.map((x, k) => <li key={k}>{x}</li>)}</ul>
        </>
      )}
      {i.actionItems.length > 0 && (
        <>
          <h4>Tindak lanjut</h4>
          <ul>{i.actionItems.map((x, k) => <li key={k}>{x}</li>)}</ul>
        </>
      )}
    </div>
  );
}

export function CompactRow(p: ItemActions) {
  const { i } = p;
  const now = useLiveNow();
  const t = tone(i, now);
  return (
    <article className={`crow t-${t}`}>
      <div className="crow-main">
        <div className="crow-info" onClick={p.onExpand}>
          <div className="crow-top">
            <span className="kind">{kindLabel(i.kind)}</span>
            <span className="crow-ticket" title={i.ticket}>{i.ticket}</span>
            <span className={`badge${i.isResolved && isLate(i, now) ? " b-over" : ""}`}>{badge(i, now)}</span>
            {i.isPaused && i.holdReason && <span className="crow-hold" title={i.holdReason}>Ditahan: {i.holdReason}</span>}
          </div>
          <div className="crow-title" title={i.title}>{i.title}</div>
          <div className="crow-sub">
            <span title={i.location}>{i.location}</span>
            <span title={i.tim}>· {i.tim}</span>
            {i.createdByName && <span>· Input oleh {i.createdByName}</span>}
            <span>· Dibuka {fmtWIB(i.openedAt)}</span>
            {i.isResolved && i.resolvedAt && <span>· Selesai {fmtWIB(i.resolvedAt)}</span>}
          </div>
        </div>
        <div className="crow-right">
          <div className="crow-count">{countdown(i, now)}</div>
          <div className="crow-elapsed">Berjalan {elapsedLabel(i, now)}</div>
          <div className="crow-actions">
            <button className="btn sm wa" onClick={p.onCopyWA}>FU WhatsApp</button>
            {!i.isResolved && (
              <button className="btn sm" onClick={p.onPause}>{i.isPaused ? "Lanjutkan" : "Tahan"}</button>
            )}
            <button className="btn sm" onClick={p.onResolve}>{i.isResolved ? "Buka kembali" : "Selesai"}</button>
            {(i.isResolved || i.isArchived) && (
              <button className="btn sm" onClick={p.onArchive}>{i.isArchived ? "Pulihkan" : "Arsipkan"}</button>
            )}
            <button className="btn sm" onClick={p.onEdit}>Ubah</button>
            <button className="btn sm" onClick={p.onExpand}>{p.expanded ? "Tutup" : "Detail"}</button>
            {!i.isResolved && !i.isArchived && <button className="btn sm danger" onClick={p.onDelete}>Arsipkan</button>}
          </div>
        </div>
      </div>
      {p.expanded && <DetailBody i={i} />}
    </article>
  );
}

export function Card(p: ItemActions) {
  const { i } = p;
  const now = useLiveNow();
  const t = tone(i, now);
  const rem = signedRemaining(i, now);
  const deadline = i.openedAt + i.slaHours * 3600_000 + totalPausedSec(i, now) * 1000;

  return (
    <article className={`card t-${t}`}>
      <div className="card-top">
        <span className="kind">{kindLabel(i.kind)}</span>
        <span className={`badge${i.isResolved && isLate(i, now) ? " b-over" : ""}`}>{badge(i, now)}</span>
      </div>
      <div className="ticket" title={i.ticket}>
        {i.ticket}{i.secondaryTicket ? ` / ${i.secondaryTicket}` : ""}
      </div>
      <h3 className="title" title={i.title}>{i.title}</h3>

      <div className="count">{countdown(i, now)}</div>
      <div className="meter"><i style={{ width: `${Math.round(progress(i, now) * 100)}%` }} /></div>
      <div className="count-sub">
        <span>Dibuka {fmtWIB(i.openedAt)}</span>
        <span>
          {i.isResolved && i.resolvedAt
            ? `Selesai ${fmtWIB(i.resolvedAt)}`
            : rem > 0
              ? `Batas ${fmtWIB(deadline)}`
              : "SLA terlewat"}
        </span>
      </div>
      <div className="elapsed">
        Berjalan <b>{elapsedLabel(i, now)}</b>
        {i.isPaused && <span className="elapsed-hold">· Ditahan {formatDurationShort(Math.round(totalPausedSec(i, now)))}</span>}
      </div>

      {i.isPaused && i.holdReason && (
        <div className="hold-pill" title={i.holdReason}>Ditahan: {i.holdReason}</div>
      )}

      <div className="meta">
        <div><span>Lokasi</span><b title={i.location}>{i.location}</b></div>
        <div><span>Dampak</span><b>{i.impact} pengguna</b></div>
        <div><span>Perangkat</span><b title={i.device}>{i.device}</b></div>
        <div><span>PIC</span><b title={i.pic}>{i.pic}</b></div>
        <div><span>Area</span><b>{i.areaId?.toUpperCase() ?? "Belum dipetakan"}</b></div>
        <div><span>Diinput oleh</span><b title={i.createdByName}>{i.createdByName ?? "Belum tercatat"}</b></div>
        <div style={{ gridColumn: "1 / -1" }}><span>Kode tim</span><b title={i.tim}>{i.tim}</b></div>
      </div>

      <div className="actions">
        <button className="btn sm wa" onClick={p.onCopyWA}>FU WhatsApp</button>
        {!i.isResolved && (
          <button className="btn sm" onClick={p.onPause}>{i.isPaused ? "Lanjutkan" : "Tahan"}</button>
        )}
        <button className="btn sm" onClick={p.onResolve}>{i.isResolved ? "Buka kembali" : "Selesai"}</button>
        {(i.isResolved || i.isArchived) && (
          <button className="btn sm" onClick={p.onArchive}>{i.isArchived ? "Pulihkan" : "Arsipkan"}</button>
        )}
        <button className="btn sm" onClick={p.onEdit}>Ubah</button>
        <button className="btn sm" onClick={p.onExpand}>{p.expanded ? "Tutup" : "Detail"}</button>
        {!i.isResolved && !i.isArchived && <button className="btn sm danger" onClick={p.onDelete}>Arsipkan</button>}
      </div>

      {p.expanded && <DetailBody i={i} />}
    </article>
  );
}
