"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Filter, Incident, KpiPeriod, Sort } from "@/lib/types";
import { parseAll } from "@/lib/parser";
import { SAMPLE_TEXT } from "@/lib/samples";
import {
  KPI_PERIODS,
  SLA_TARGET,
  badge,
  buildFollowUpWA,
  buildKpiRecapWA,
  counts,
  countdown,
  filterByPeriod,
  fmtWIB,
  formatDurationShort,
  fromWibInputValue,
  incidentsToCsv,
  kpiAll,
  kpiByTeam,
  mergeIngest,
  progress,
  signedRemaining,
  toMapsLink,
  toWaLink,
  toWibInputValue,
  tone,
  totalPausedSec,
  visible,
} from "@/lib/sla";
import type { Kpi } from "@/lib/sla";

const CACHE_KEY = "fiberstar_sla_cache_v1";

const HOLD_PRESETS = [
  "Tunggu akses gedung",
  "Tunggu pelanggan",
  "Kendala PLN / Cuaca",
  "Izin lokasi / Keamanan",
  "Tunggu material / tim bantu",
];

function readCache(): Incident[] | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Incident[]) : null;
  } catch {
    return null;
  }
}

function writeCache(list: Incident[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list));
  } catch {
    // abaikan jika storage penuh / mode privat
  }
}

async function copyText(str: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(str);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = str;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

const FILTERS: { key: Filter; label: string; alert?: boolean }[] = [
  { key: "all", label: "Semua" },
  { key: "active", label: "Aktif" },
  { key: "critical", label: "≤1 Jam", alert: true },
  { key: "overdue", label: "Over SLA", alert: true },
  { key: "paused", label: "Hold" },
  { key: "resolved", label: "Done" },
  { key: "archived", label: "Arsip" },
];

export default function Dashboard() {
  const router = useRouter();
  const [items, setItems] = useState<Incident[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>("all");
  const [period, setPeriod] = useState<KpiPeriod>("all");
  const [sort, setSort] = useState<Sort>("urgent");
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [holdTarget, setHoldTarget] = useState<Incident | null>(null);
  const [editTarget, setEditTarget] = useState<Incident | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Incident | null>(null);

  const inflight = useRef(0);
  const itemsRef = useRef<Incident[]>([]);
  itemsRef.current = items;
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const say = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  const unauth = useCallback(() => router.replace("/login"), [router]);

  const pull = useCallback(async () => {
    if (inflight.current > 0) return;
    try {
      const r = await fetch("/api/incidents", { cache: "no-store" });
      if (r.status === 401) return unauth();
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (inflight.current === 0) {
        const list = j.incidents as Incident[];
        setItems(list);
        writeCache(list);
      }
      setOnline(true);
    } catch (e) {
      setOnline(false);
      if (!loaded) say(e instanceof Error ? e.message : "Gagal memuat data", true);
    } finally {
      setLoaded(true);
    }
  }, [loaded, say, unauth]);

  useEffect(() => {
    const cached = readCache();
    if (cached && cached.length) {
      setItems(cached);
      setLoaded(true);
    }
    pull();
    const t = setInterval(pull, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function call(method: "POST" | "DELETE", body: unknown) {
    inflight.current++;
    try {
      const r = await fetch("/api/incidents", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (r.status === 401) return unauth();
      if (!r.ok) throw new Error((await r.json()).error ?? "Gagal menyimpan");
      setOnline(true);
    } catch (e) {
      setOnline(false);
      say(e instanceof Error ? e.message : "Gagal menyimpan", true);
    } finally {
      inflight.current--;
    }
  }

  function ingest(raw: string) {
    const ts = Date.now();
    const parsed = parseAll(raw, ts);
    if (!parsed.length) return say("Format teks tidak terbaca. Pastikan teks tiket valid.", true);
    const { list, touched, added, updated } = mergeIngest(itemsRef.current, parsed, ts);
    setItems(list);
    writeCache(list);
    if (filter === "resolved" || filter === "paused" || filter === "archived") setFilter("all");
    call("POST", { incidents: touched });
    const resolvedCount = touched.filter((t) => t.isResolved).length;
    if (added && updated) say(`+${added} tiket baru, ${updated} diperbarui.`);
    else if (added === 1 && resolvedCount === 1) say(`Tiket close ditambahkan: ${touched[0].ticket} (cek jam selesai lalu klik Arsipkan Done).`);
    else if (added === 1) say(`Countdown dimulai: ${touched[0].ticket}`);
    else if (added && resolvedCount === added) say(`+${added} tiket close ditambahkan (cek jam selesai lalu klik Arsipkan Done).`);
    else if (added) say(`+${added} tiket ditambahkan & countdown dimulai.`);
    else say(`${updated} tiket diperbarui.`);
  }

  function addFromText() {
    ingest(text);
    setText("");
  }

  async function addFromClipboard() {
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) return say("Clipboard kosong.", true);
      ingest(t);
    } catch {
      say("Tidak bisa membaca clipboard. Tempel manual ke kotak teks.", true);
    }
  }

  function mutate(id: string, fn: (i: Incident, ts: number) => Incident) {
    const ts = Date.now();
    const cur = itemsRef.current.find((i) => i.id === id);
    if (!cur) return;
    const next = { ...fn({ ...cur }, ts), version: (cur.version ?? 0) + 1, updatedAt: ts };
    setItems((l) => {
      const out = l.map((i) => (i.id === id ? next : i));
      writeCache(out);
      return out;
    });
    call("POST", { incidents: [next] });
  }

  function mutateMany(ids: string[], fn: (i: Incident, ts: number) => Incident, msg: string) {
    if (!ids.length) return;
    const ts = Date.now();
    const idSet = new Set(ids);
    const touched: Incident[] = [];
    const nextList = itemsRef.current.map((cur) => {
      if (!idSet.has(cur.id)) return cur;
      const next = { ...fn({ ...cur }, ts), version: (cur.version ?? 0) + 1, updatedAt: ts };
      touched.push(next);
      return next;
    });
    if (!touched.length) return;
    setItems(nextList);
    writeCache(nextList);
    call("POST", { incidents: touched });
    say(msg);
  }

  const startHold = (id: string, reason: string) => {
    const clean = reason.trim();
    mutate(id, (i, ts) => {
      if (i.isResolved || i.isPaused) return i;
      const hist = [...(i.holdHistory ?? [])];
      hist.push({ startedAt: ts, endedAt: null, reason: clean || "Tanpa catatan" });
      i.pauseStartedAt = ts;
      i.isPaused = true;
      i.holdReason = clean;
      i.holdHistory = hist;
      return i;
    });
    setHoldTarget(null);
    say(clean ? `Tiket di-Hold: ${clean}` : "Tiket di-Hold.");
  };

  const resumeHold = (id: string) => {
    mutate(id, (i, ts) => {
      if (!i.isPaused) return i;
      i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
      i.pauseStartedAt = null;
      i.isPaused = false;
      i.holdReason = "";
      if (i.holdHistory?.length) {
        const hist = i.holdHistory.map((h) => ({ ...h }));
        const last = hist[hist.length - 1];
        if (last && last.endedAt == null) last.endedAt = ts;
        i.holdHistory = hist;
      }
      return i;
    });
    say("Countdown dilanjutkan.");
  };

  const toggleResolve = (id: string) =>
    mutate(id, (i, ts) => {
      if (i.isResolved) {
        i.isResolved = false;
        i.resolvedAt = null;
        i.isArchived = false;
        i.archivedAt = null;
        if (i.status === "DONE" || i.status === "CLOSED") i.status = "DOWN";
      } else {
        if (i.isPaused) {
          i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
          i.pauseStartedAt = null;
          i.isPaused = false;
          i.holdReason = "";
          if (i.holdHistory?.length) {
            const hist = i.holdHistory.map((h) => ({ ...h }));
            const last = hist[hist.length - 1];
            if (last && last.endedAt == null) last.endedAt = ts;
            i.holdHistory = hist;
          }
        }
        i.isResolved = true;
        i.resolvedAt = ts;
      }
      return i;
    });

  const toggleArchive = (id: string) => {
    const cur = itemsRef.current.find((x) => x.id === id);
    if (!cur) return;
    const archiving = !cur.isArchived;
    mutate(id, (i, ts) => {
      i.isArchived = archiving;
      i.archivedAt = archiving ? ts : null;
      return i;
    });
    say(archiving ? "Tiket diarsipkan (tetap masuk hitungan KPI)." : "Tiket dikembalikan dari Arsip.");
  };

  function saveEdit(updated: Incident) {
    const ts = Date.now();
    const next: Incident = { ...updated, version: (updated.version ?? 0) + 1, updatedAt: ts };
    setItems((l) => {
      const out = l.map((i) => (i.id === next.id ? next : i));
      writeCache(out);
      return out;
    });
    call("POST", { incidents: [next] });
    setEditTarget(null);
    say(`Perubahan ${next.ticket} disimpan.`);
  }

  function remove(ids: string[], msg: string) {
    if (!ids.length) return;
    setItems((l) => {
      const out = l.filter((i) => !ids.includes(i.id));
      writeCache(out);
      return out;
    });
    call("DELETE", { ids });
    say(msg);
  }

  async function copyFollowUp(i: Incident) {
    const ok = await copyText(buildFollowUpWA(i, Date.now()));
    say(ok ? `Pesan FU WA untuk ${i.ticket} disalin.` : "Gagal menyalin pesan.", !ok);
  }

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
    router.replace("/login");
  }

  const periodItems = useMemo(() => filterByPeriod(items, period, now), [items, period, now]);
  const periodLabel = KPI_PERIODS.find((p) => p.key === period)?.label ?? "Semua";
  const kAll = useMemo(() => kpiAll(periodItems, now), [periodItems, now]);
  const kTeams = useMemo(() => kpiByTeam(periodItems, now), [periodItems, now]);
  const c = useMemo(() => counts(items, now), [items, now]);
  const list = useMemo(() => visible(items, filter, sort, query, now), [items, filter, sort, query, now]);
  const resolvedActiveIds = items.filter((i) => i.isResolved && !i.isArchived).map((i) => i.id);

  async function copyKpiWA() {
    const ok = await copyText(buildKpiRecapWA(kAll, kTeams, periodLabel, Date.now()));
    say(ok ? `Rekap KPI (${periodLabel}) disalin — siap tempel ke WA.` : "Gagal menyalin rekap.", !ok);
  }

  function exportCsv() {
    if (!periodItems.length) return say("Belum ada tiket pada periode ini untuk di-export.", true);
    const csv = incidentsToCsv(periodItems, Date.now());
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `trident-jkt-sla-${period}-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    say(`Export CSV (${periodItems.length} tiket) selesai.`);
  }

  return (
    <div className="wrap">
      <header className="bar">
        <div className="brand">
          <div className="logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v18" />
              <path d="M5 7v3a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V7" />
              <path d="M12 3l-2 2.5M12 3l2 2.5M5 7l-1.5 2M5 7l1.5 2M19 7l-1.5 2M19 7l1.5 2" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-title">TRIDENT JKT</span>
            <span className="brand-sub">Fiber SLA Command · Jakarta Barat · Utara · Pusat</span>
          </div>
        </div>
        <div className="bar-right">
          <span><span className={`dot ${online ? "" : "off"}`} />{online ? "Tersinkron" : "Offline"}</span>
          <button className="link" onClick={logout}>Keluar</button>
        </div>
      </header>

      <KpiPanel
        all={kAll}
        teams={kTeams}
        period={period}
        onPeriod={setPeriod}
        onCopyWA={copyKpiWA}
        onExportCsv={exportCsv}
      />

      <section className="paste">
        <textarea
          placeholder="Tempel teks tiket dari WA di sini (bisa banyak tiket sekaligus)…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="paste-actions">
          <span className="hint">Countdown 6 jam dimulai otomatis dari waktu open tiket.</span>
          <div className="row">
            <button className="btn" onClick={addFromClipboard}>Dari clipboard</button>
            <button className="btn primary" onClick={addFromText} disabled={!text.trim()}>Tambah tiket</button>
          </div>
        </div>
      </section>

      {toast && <div className={`toast ${toast.err ? "err" : ""}`}>{toast.msg}</div>}

      <nav className="tabs">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className={`tab ${filter === f.key ? "on" : ""} ${f.alert && c[f.key] > 0 ? "alert" : ""}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <b>{c[f.key]}</b>
          </button>
        ))}
      </nav>

      <div className="tools">
        <input type="search" placeholder="Cari tiket, lokasi, device, PIC, tim, catatan…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="urgent">Paling kritis</option>
          <option value="newest">Terbaru</option>
          <option value="ticket">No. tiket</option>
        </select>
        {resolvedActiveIds.length > 0 && (
          <button
            className="btn"
            onClick={() =>
              mutateMany(
                resolvedActiveIds,
                (i, ts) => ({ ...i, isArchived: true, archivedAt: ts }),
                `${resolvedActiveIds.length} tiket Done diarsipkan (tetap masuk KPI).`,
              )
            }
          >
            Arsipkan Done ({resolvedActiveIds.length})
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <p>
            {!loaded
              ? "Memuat…"
              : filter === "archived"
                ? "Belum ada tiket di Arsip."
                : items.length
                  ? "Tidak ada tiket yang cocok."
                  : "Belum ada tiket."}
          </p>
          {loaded && !items.length && (
            <button className="btn" onClick={() => ingest(SAMPLE_TEXT)}>Muat contoh tiket</button>
          )}
        </div>
      ) : (
        <div className="grid">
          {list.map((i) => (
            <Card
              key={i.id}
              i={i}
              now={now}
              expanded={open === i.id}
              onExpand={() => setOpen(open === i.id ? null : i.id)}
              onPause={() => (i.isPaused ? resumeHold(i.id) : setHoldTarget(i))}
              onResolve={() => toggleResolve(i.id)}
              onArchive={() => toggleArchive(i.id)}
              onCopyWA={() => copyFollowUp(i)}
              onEdit={() => setEditTarget(i)}
              onDelete={() => setDeleteTarget(i)}
            />
          ))}
        </div>
      )}

      {holdTarget && (
        <HoldModal
          incident={holdTarget}
          onClose={() => setHoldTarget(null)}
          onConfirm={(reason) => startHold(holdTarget.id, reason)}
        />
      )}

      {editTarget && (
        <EditModal
          incident={editTarget}
          onClose={() => setEditTarget(null)}
          onSave={saveEdit}
        />
      )}

      {deleteTarget && (
        <ConfirmDeleteModal
          incident={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onArchiveInstead={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            toggleArchive(id);
          }}
          onConfirm={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            remove([id], "Tiket dihapus permanen.");
          }}
        />
      )}
    </div>
  );
}

const fmtPct = (v: number | null) => (v == null ? "–" : `${v.toFixed(v === 100 ? 0 : 1)}%`);
const kpiTone = (v: number | null) => (v == null ? "na" : v >= SLA_TARGET ? "good" : "bad");

function KpiPanel({
  all,
  teams,
  period,
  onPeriod,
  onCopyWA,
  onExportCsv,
}: {
  all: Kpi;
  teams: (Kpi & { team: string })[];
  period: KpiPeriod;
  onPeriod: (p: KpiPeriod) => void;
  onCopyWA: () => void;
  onExportCsv: () => void;
}) {
  return (
    <section className="kpi">
      <div className="kpi-head">
        <div>
          <div className="kpi-title">KPI Area & Tiket</div>
          <div className="kpi-target">Target SLA {SLA_TARGET}% · termasuk tiket di Arsip</div>
        </div>
        <div className="kpi-controls">
          <div className="seg" role="tablist" aria-label="Periode KPI">
            {KPI_PERIODS.map((p) => (
              <button
                key={p.key}
                className={`seg-btn ${period === p.key ? "on" : ""}`}
                onClick={() => onPeriod(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="row">
            <button className="btn sm" onClick={onCopyWA}>Copy Rekap WA</button>
            <button className="btn sm" onClick={onExportCsv}>Export CSV</button>
          </div>
        </div>
      </div>

      <div className="kpi-main">
        <div className={`kpi-big k-${kpiTone(all.pct)}`}>
          <span className="kpi-num">{fmtPct(all.pct)}</span>
          <span className="kpi-lbl">
            {all.pct == null
              ? "Belum ada tiket final"
              : all.pct >= SLA_TARGET
                ? "Target tercapai"
                : `Di bawah target ${SLA_TARGET}%`}
          </span>
          <div className="kpi-bar">
            <i style={{ width: `${all.pct ?? 0}%` }} />
            <u style={{ left: `${SLA_TARGET}%` }} />
          </div>
        </div>
        <div className="kpi-stats">
          <div><b>{all.total}</b><span>Total tiket</span></div>
          <div className="s-good"><b>{all.met}</b><span>Sesuai SLA</span></div>
          <div className="s-bad"><b>{all.breached}</b><span>Lewat SLA</span></div>
          <div><b>{formatDurationShort(all.mttrSeconds)}</b><span>MTTR</span></div>
          <div><b>{all.running}</b><span>Berjalan</span></div>
          <div><b>{all.paused}</b><span>Hold</span></div>
        </div>
      </div>

      <div className="kpi-title kpi-sub">KPI Tim</div>
      {teams.length === 0 ? (
        <div className="kpi-empty">Belum ada data tim pada periode ini.</div>
      ) : (
        <div className="team-grid">
          {teams.map((t) => (
            <div key={t.team} className="team">
              <div className="team-top">
                <span className="team-name" title={t.team}>{t.team}</span>
                <span className={`team-pct k-${kpiTone(t.pct)}`}>{fmtPct(t.pct)}</span>
              </div>
              <div className="kpi-bar sm">
                <i className={`k-${kpiTone(t.pct)}`} style={{ width: `${t.pct ?? 0}%` }} />
                <u style={{ left: `${SLA_TARGET}%` }} />
              </div>
              <div className="team-sub">
                {t.total} tiket · {t.met} ok · {t.breached} lewat · MTTR {formatDurationShort(t.mttrSeconds)}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Card(p: {
  i: Incident;
  now: number;
  expanded: boolean;
  onExpand: () => void;
  onPause: () => void;
  onResolve: () => void;
  onArchive: () => void;
  onCopyWA: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { i, now } = p;
  const t = tone(i, now);
  const rem = signedRemaining(i, now);
  const deadline = i.openedAt + i.slaHours * 3600_000 + totalPausedSec(i, now) * 1000;
  const mapsUrl = toMapsLink(i.address, i.location);
  const waUrl = toWaLink(i.contact);

  return (
    <article className={`card t-${t}`}>
      <div className="card-top">
        <span className="kind">{i.kind}</span>
        <span className="badge">{badge(i, now)}</span>
      </div>
      <div className="ticket" title={i.ticket}>
        {i.ticket}{i.secondaryTicket ? ` / ${i.secondaryTicket}` : ""}
      </div>
      <h3 className="title" title={i.title}>{i.title}</h3>

      <div className="count">{countdown(i, now)}</div>
      <div className="meter"><i style={{ width: `${Math.round(progress(i, now) * 100)}%` }} /></div>
      <div className="count-sub">
        <span>Open {fmtWIB(i.openedAt)}</span>
        <span>
          {i.isResolved && i.resolvedAt
            ? `Selesai ${fmtWIB(i.resolvedAt)}`
            : rem > 0
              ? `Batas ${fmtWIB(deadline)}`
              : "Lewat SLA"}
        </span>
      </div>

      {i.isPaused && i.holdReason && (
        <div className="hold-pill" title={i.holdReason}>Hold: {i.holdReason}</div>
      )}

      <div className="meta">
        <div><span>Lokasi</span><b title={i.location}>{i.location}</b></div>
        <div><span>Dampak</span><b>{i.impact} user</b></div>
        <div><span>Device</span><b title={i.device}>{i.device}</b></div>
        <div><span>PIC</span><b title={i.pic}>{i.pic}</b></div>
        <div style={{ gridColumn: "1 / -1" }}><span>Tim</span><b title={i.tim}>{i.tim}</b></div>
      </div>

      <div className="actions">
        <button className="btn sm wa" onClick={p.onCopyWA}>Copy FU WA</button>
        {!i.isResolved && (
          <button className="btn sm" onClick={p.onPause}>{i.isPaused ? "Lanjut" : "Hold"}</button>
        )}
        <button className="btn sm" onClick={p.onResolve}>{i.isResolved ? "Buka lagi" : "Selesai"}</button>
        {i.isResolved && (
          <button className="btn sm" onClick={p.onArchive}>{i.isArchived ? "Pulihkan" : "Arsip"}</button>
        )}
        <button className="btn sm" onClick={p.onEdit}>Edit</button>
        <button className="btn sm" onClick={p.onExpand}>{p.expanded ? "Tutup" : "Detail"}</button>
        <button className="btn sm danger" onClick={p.onDelete}>Hapus</button>
      </div>

      {p.expanded && (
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
                Cari lokasi di Google Maps ↗
              </a>
            </div>
          )}
          {i.notes && (
            <div className="note-box">
              <b>Catatan PIC:</b> {i.notes}
            </div>
          )}
          <div className="addr">Sumber waktu open: {i.openTimeSource} · SLA {i.slaHours} jam</div>
          {i.holdHistory && i.holdHistory.length > 0 && (
            <>
              <h4>Riwayat Hold ({i.holdHistory.length})</h4>
              <ul>
                {i.holdHistory.map((h, k) => (
                  <li key={k}>
                    {fmtWIB(h.startedAt)} – {h.endedAt ? fmtWIB(h.endedAt) : "sekarang"}: {h.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
          {i.complaints.length > 0 && (
            <>
              <h4>Komplain user ({i.complaints.length})</h4>
              <ul>{i.complaints.map((x, k) => <li key={k}>{x}</li>)}</ul>
            </>
          )}
          {i.actionItems.length > 0 && (
            <>
              <h4>Action item</h4>
              <ul>{i.actionItems.map((x, k) => <li key={k}>{x}</li>)}</ul>
            </>
          )}
        </div>
      )}
    </article>
  );
}

function HoldModal({
  incident,
  onClose,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Hold Tiket · {incident.ticket}</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">Catat alasan Hold supaya tercatat rapi saat evaluasi SLA.</p>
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
          placeholder="Atau tulis alasan khusus…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          autoFocus
        />
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn primary" onClick={() => onConfirm(reason)}>Mulai Hold</button>
        </div>
      </div>
    </div>
  );
}

function EditModal({
  incident,
  onClose,
  onSave,
}: {
  incident: Incident;
  onClose: () => void;
  onSave: (updated: Incident) => void;
}) {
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
  const [holdMins, setHoldMins] = useState(() => String(Math.round(incident.pausedSeconds / 60)));
  const [notes, setNotes] = useState(incident.notes ?? "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsedOpen = fromWibInputValue(openWib);
    const parsedClose = isResolved ? fromWibInputValue(closeWib) : null;
    const parsedSla = parseFloat(slaHours);
    const parsedHold = parseFloat(holdMins);
    const validSla = Number.isFinite(parsedSla) && parsedSla > 0 && parsedSla <= 168 ? parsedSla : incident.slaHours;
    const validHoldSec = Number.isFinite(parsedHold) && parsedHold >= 0 ? Math.round(parsedHold * 60) : incident.pausedSeconds;
    const openChanged = parsedOpen !== null && Math.abs(parsedOpen - incident.openedAt) >= 60_000;
    onSave({
      ...incident,
      title: title.trim() || incident.title,
      tim: tim.trim() || "-",
      pic: pic.trim() || "-",
      location: location.trim() || "-",
      device: device.trim() || "-",
      portPon: portPon.trim() || "-",
      slaHours: validSla,
      openedAt: openChanged && parsedOpen !== null ? parsedOpen : incident.openedAt,
      openTimeSource: openChanged ? "Manual" : incident.openTimeSource,
      pausedSeconds: validHoldSec,
      isResolved,
      resolvedAt: isResolved ? (parsedClose ?? incident.resolvedAt ?? Date.now()) : null,
      status: isResolved ? "CLOSED" : incident.status === "CLOSED" || incident.status === "DONE" ? "DOWN" : incident.status,
      isPaused: isResolved ? false : incident.isPaused,
      pauseStartedAt: isResolved ? null : incident.pauseStartedAt,
      notes: notes.trim(),
    });
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal modal-lg" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Edit Tiket · {incident.ticket}</h3>
          <button type="button" className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <div className="form-grid">
          <label className="full">
            <span>Site / Judul</span>
            <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="full">
            <span>Tim Lapangan</span>
            <input className="field" placeholder="Contoh: IRVAN ARDIANSYAH (J) JK1-FO1" value={tim} onChange={(e) => setTim(e.target.value)} />
          </label>
          <label>
            <span>PIC</span>
            <input className="field" value={pic} onChange={(e) => setPic(e.target.value)} />
          </label>
          <label>
            <span>Lokasi / Area</span>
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
            <span>Waktu Open (WIB)</span>
            <input type="datetime-local" className="field" value={openWib} onChange={(e) => setOpenWib(e.target.value)} />
          </label>
          <label>
            <span>Target SLA (Jam)</span>
            <input type="number" step="0.5" min="0.5" max="168" className="field" value={slaHours} onChange={(e) => setSlaHours(e.target.value)} />
          </label>
          <label>
            <span>Total Hold (Menit)</span>
            <input type="number" min="0" max="10080" className="field" value={holdMins} onChange={(e) => setHoldMins(e.target.value)} />
          </label>
          <label>
            <span>Status Tiket</span>
            <button
              type="button"
              className={`btn ${isResolved ? "wa" : ""}`}
              style={{ height: 40 }}
              onClick={() => setIsResolved((v) => !v)}
            >
              {isResolved ? "Sudah Close (Done)" : "Masih Aktif"}
            </button>
          </label>
          {isResolved && (
            <label className="full">
              <span>Waktu Selesai / Close (WIB)</span>
              <input type="datetime-local" className="field" value={closeWib} onChange={(e) => setCloseWib(e.target.value)} />
            </label>
          )}
          <label className="full">
            <span>Catatan PIC Area</span>
            <textarea className="field" rows={3} placeholder="Catatan koordinasi, akses, kendala…" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>Batal</button>
          <button type="submit" className="btn primary">Simpan Perubahan</button>
        </div>
      </form>
    </div>
  );
}

function ConfirmDeleteModal({
  incident,
  onClose,
  onArchiveInstead,
  onConfirm,
}: {
  incident: Incident;
  onClose: () => void;
  onArchiveInstead: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Hapus tiket {incident.ticket}?</h3>
          <button className="modal-x" onClick={onClose} aria-label="Tutup">×</button>
        </div>
        <p className="modal-sub">
          Menghapus permanen akan mengeluarkan tiket ini dari hitungan <b>KPI 95%</b>.
          {incident.isResolved && !incident.isArchived
            ? " Jika hanya ingin membersihkan antrean tapi histori KPI tetap utuh, pilih Arsipkan."
            : ""}
        </p>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Batal</button>
          {incident.isResolved && !incident.isArchived && (
            <button className="btn primary" onClick={onArchiveInstead}>Arsipkan Saja</button>
          )}
          <button className="btn danger" onClick={onConfirm}>Hapus Permanen</button>
        </div>
      </div>
    </div>
  );
}
