"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Filter, Incident, Sort } from "@/lib/types";
import { parseAll } from "@/lib/parser";
import { SAMPLE_TEXT } from "@/lib/samples";
import {
  SLA_TARGET, badge, counts, countdown, fmtWIB, kpiAll, kpiByTeam, mergeIngest, progress, signedRemaining, tone, visible,
} from "@/lib/sla";
import type { Kpi } from "@/lib/sla";

const CACHE_KEY = "fiberstar_sla_cache_v1";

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

const FILTERS: { key: Filter; label: string; alert?: boolean }[] = [
  { key: "all", label: "Semua" },
  { key: "active", label: "Aktif" },
  { key: "critical", label: "≤1 Jam", alert: true },
  { key: "overdue", label: "Over SLA", alert: true },
  { key: "paused", label: "Hold" },
  { key: "resolved", label: "Done" },
];

export default function Dashboard() {
  const router = useRouter();
  const [items, setItems] = useState<Incident[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("urgent");
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [toast, setToast] = useState<{ msg: string; err: boolean } | null>(null);
  const [online, setOnline] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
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
    if (filter === "resolved" || filter === "paused") setFilter("all");
    call("POST", { incidents: touched });
    if (added && updated) say(`+${added} tiket baru, ${updated} diperbarui.`);
    else if (added === 1) say(`Countdown dimulai: ${touched[0].ticket}`);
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
    const next = { ...fn({ ...cur }, ts), updatedAt: ts };
    setItems((l) => {
      const out = l.map((i) => (i.id === id ? next : i));
      writeCache(out);
      return out;
    });
    call("POST", { incidents: [next] });
  }

  const togglePause = (id: string) =>
    mutate(id, (i, ts) => {
      if (i.isResolved) return i;
      if (i.isPaused) {
        i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
        i.pauseStartedAt = null;
        i.isPaused = false;
      } else {
        i.pauseStartedAt = ts;
        i.isPaused = true;
      }
      return i;
    });

  const toggleResolve = (id: string) =>
    mutate(id, (i, ts) => {
      if (i.isResolved) {
        i.isResolved = false;
        i.resolvedAt = null;
        if (i.status === "DONE" || i.status === "CLOSED") i.status = "DOWN";
      } else {
        if (i.isPaused) {
          i.pausedSeconds += Math.max(0, (ts - (i.pauseStartedAt ?? ts)) / 1000);
          i.pauseStartedAt = null;
          i.isPaused = false;
        }
        i.isResolved = true;
        i.resolvedAt = ts;
      }
      return i;
    });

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

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
    router.replace("/login");
  }

  const c = useMemo(() => counts(items, now), [items, now]);
  const list = useMemo(() => visible(items, filter, sort, query, now), [items, filter, sort, query, now]);
  const kAll = useMemo(() => kpiAll(items, now), [items, now]);
  const kTeams = useMemo(() => kpiByTeam(items, now), [items, now]);
  const resolvedIds = items.filter((i) => i.isResolved).map((i) => i.id);

  return (
    <div className="wrap">
      <header className="bar">
        <div className="brand">
          <div className="logo"><i /></div>
          FiberStar SLA
        </div>
        <div className="bar-right">
          <span><span className={`dot ${online ? "" : "off"}`} />{online ? "Tersinkron" : "Offline"}</span>
          <button className="link" onClick={logout}>Keluar</button>
        </div>
      </header>

      <KpiPanel all={kAll} teams={kTeams} />

      <section className="paste">
        <textarea
          placeholder="Tempel teks tiket di sini (bisa banyak tiket sekaligus)…"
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
        <input type="search" placeholder="Cari tiket, lokasi, device, PIC…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="urgent">Paling kritis</option>
          <option value="newest">Terbaru</option>
          <option value="ticket">No. tiket</option>
        </select>
        {resolvedIds.length > 0 && (
          <button className="btn" onClick={() => remove(resolvedIds, `${resolvedIds.length} tiket Done dihapus.`)}>
            Hapus Done
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="empty">
          <p>{!loaded ? "Memuat…" : items.length ? "Tidak ada tiket yang cocok." : "Belum ada tiket."}</p>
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
              onPause={() => togglePause(i.id)}
              onResolve={() => toggleResolve(i.id)}
              onDelete={() => {
                if (confirm(`Hapus tiket ${i.ticket}?`)) remove([i.id], "Tiket dihapus.");
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const fmtPct = (v: number | null) => (v == null ? "–" : `${v.toFixed(v === 100 ? 0 : 1)}%`);
const kpiTone = (v: number | null) => (v == null ? "na" : v >= SLA_TARGET ? "good" : "bad");

function KpiPanel({ all, teams }: { all: Kpi; teams: (Kpi & { team: string })[] }) {
  return (
    <section className="kpi">
      <div className="kpi-head">
        <div className="kpi-title">KPI Tiket</div>
        <div className="kpi-target">Target SLA {SLA_TARGET}% · semua tiket</div>
      </div>
      <div className="kpi-main">
        <div className={`kpi-big k-${kpiTone(all.pct)}`}>
          <span className="kpi-num">{fmtPct(all.pct)}</span>
          <span className="kpi-lbl">{all.pct == null ? "Belum ada tiket final" : all.pct >= SLA_TARGET ? "Target tercapai" : `Di bawah target ${SLA_TARGET}%`}</span>
          <div className="kpi-bar"><i style={{ width: `${all.pct ?? 0}%` }} /><u style={{ left: `${SLA_TARGET}%` }} /></div>
        </div>
        <div className="kpi-stats">
          <div><b>{all.total}</b><span>Total tiket</span></div>
          <div className="s-good"><b>{all.met}</b><span>Sesuai SLA</span></div>
          <div className="s-bad"><b>{all.breached}</b><span>Lewat SLA</span></div>
          <div><b>{all.running}</b><span>Berjalan</span></div>
          <div><b>{all.paused}</b><span>Hold</span></div>
        </div>
      </div>
      <div className="kpi-title kpi-sub">KPI Tim</div>
      {teams.length === 0 ? (
        <div className="kpi-empty">Belum ada data tim.</div>
      ) : (
        <div className="team-grid">
          {teams.map((t) => (
            <div key={t.team} className="team">
              <div className="team-top">
                <span className="team-name" title={t.team}>{t.team}</span>
                <span className={`team-pct k-${kpiTone(t.pct)}`}>{fmtPct(t.pct)}</span>
              </div>
              <div className="kpi-bar sm"><i className={`k-${kpiTone(t.pct)}`} style={{ width: `${t.pct ?? 0}%` }} /><u style={{ left: `${SLA_TARGET}%` }} /></div>
              <div className="team-sub">{t.total} tiket · {t.met} ok · {t.breached} lewat · {t.running + t.paused} proses</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Card(p: {
  i: Incident; now: number; expanded: boolean;
  onExpand: () => void; onPause: () => void; onResolve: () => void; onDelete: () => void;
}) {
  const { i, now } = p;
  const t = tone(i, now);
  const rem = signedRemaining(i, now);
  const deadline = i.openedAt + i.slaHours * 3600_000 + i.pausedSeconds * 1000;
  return (
    <article className={`card t-${t}`}>
      <div className="card-top">
        <span className="kind">{i.kind}</span>
        <span className="badge">{badge(i, now)}</span>
      </div>
      <div className="ticket">{i.ticket}{i.secondaryTicket ? ` / ${i.secondaryTicket}` : ""}</div>
      <h3 className="title">{i.title}</h3>

      <div className="count">{countdown(i, now)}</div>
      <div className="meter"><i style={{ width: `${Math.round(progress(i, now) * 100)}%` }} /></div>
      <div className="count-sub">
        <span>Open {fmtWIB(i.openedAt)}</span>
        <span>{rem > 0 || i.isResolved ? `Batas ${fmtWIB(deadline)}` : "Lewat SLA"}</span>
      </div>

      <div className="meta">
        <div><span>Lokasi</span><b>{i.location}</b></div>
        <div><span>Dampak</span><b>{i.impact} user</b></div>
        <div><span>Device</span><b>{i.device}</b></div>
        <div><span>PIC</span><b>{i.pic}</b></div>
        <div style={{ gridColumn: "1 / -1" }}><span>Tim</span><b>{i.tim}</b></div>
      </div>

      <div className="actions">
        {!i.isResolved && (
          <button className="btn sm" onClick={p.onPause}>{i.isPaused ? "Lanjut" : "Hold"}</button>
        )}
        <button className="btn sm" onClick={p.onResolve}>{i.isResolved ? "Buka lagi" : "Selesai"}</button>
        <button className="btn sm" onClick={p.onExpand}>{p.expanded ? "Tutup" : "Detail"}</button>
        <button className="btn sm danger" onClick={p.onDelete}>Hapus</button>
      </div>

      {p.expanded && (
        <div className="detail">
          <div><b>Port/PON:</b> {i.portPon}</div>
          {i.crt && <div><b>CRT:</b> {i.crt}</div>}
          {i.contact && <div><b>Kontak:</b> {i.contact}</div>}
          {i.address && <div className="addr">{i.address}</div>}
          <div className="addr">Sumber waktu open: {i.openTimeSource} · SLA {i.slaHours} jam</div>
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
