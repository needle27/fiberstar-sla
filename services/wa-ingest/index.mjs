/**
 * Collector WhatsApp untuk TRIDENT JKT.
 * Membaca HANYA pesan dari satu pengirim di satu grup, lalu mengirim teks gabungan
 * ke /api/ingest/whatsapp. Default DRY-RUN: tidak mengirim apa pun ke API.
 */
import { createServer } from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { timingSafeEqual } from "node:crypto";
import { Browsers, DisconnectReason, makeWASocket } from "@whiskeysockets/baileys";
import QRCode from "qrcode";
import pino from "pino";
import { useEncryptedAuthState } from "./auth.mjs";
import { parseAll } from "../../lib/parser.ts";

const LIVE = process.argv.includes("--live");
const GROUP_NAME = process.env.WA_GROUP_NAME || "CLUSTER 1 ( JKT ) MS QUANTUM";
const WA_API_BASE = (process.env.WA_API_BASE || "").replace(/\/+$/, "");
const WA_INGEST_TOKEN = process.env.WA_INGEST_TOKEN || "";
const WA_COLLECTOR_TOKEN = process.env.WA_COLLECTOR_TOKEN || "";
const STATE_KEY = process.env.WA_STATE_KEY || "";
const STATE_DIR = path.resolve(process.env.WA_STATE_DIR || "./state");
const AREA_ID = process.env.WA_AREA_ID || "jak1";
const STATUS_PORT = Number(process.env.WA_STATUS_PORT || 4010);
const BACKFILL_DAYS = Math.max(0, Number(process.env.WA_BACKFILL_DAYS ?? 7));
const WINDOW_MS = Math.max(10_000, Number(process.env.WA_GROUP_WINDOW_MIN ?? 5) * 60_000);
const FLUSH_MS = 1_500;
const MAX_BUFFER_MSGS = 200;
const MAX_BUFFER_CHARS = 60_000;
const HEADER_RE = /^\s*\[?(?:INCIDENT|TSHOOT|TROUBLESHOOT|FISHBONE|GANGGUAN|TICKET)\b/i;
const TICKET_RE = /\b(?:INC\d{6,}(?:-\d+)?|T\d{4,}-\d{6}-\d{2})\b/i;
const CLOSE_RE = /^[=\-*_~`(\s]*(?:CLOSED?|TT\s*CLOSED?|DONE|CLEAR|RESOLVED|SOLVED)[=\-*_~`)\s]*$/i;

function normalizePhone(raw) {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.startsWith("0")) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith("8")) digits = `62${digits}`;
  return digits;
}

const ALLOWED_SENDER = `${normalizePhone(process.env.WA_ALLOWED_SENDER || "0819-5972-0275")}@s.whatsapp.net`;

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && timingSafeEqual(x, y);
}

const stateFile = path.join(STATE_DIR, "ingest.json");
const configFile = path.join(STATE_DIR, "config.json");

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (e) {
    if (e?.code === "ENOENT") return fallback;
    throw e;
  }
}

async function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  await fs.rename(tmp, file);
}

const ingestState = {
  processed: {},
  lastTimestamp: 0,
  ...(await readJson(stateFile, {})),
};
const pinnedConfig = await readJson(configFile, {});
let groupJid = pinnedConfig.groupJid || "";
let lidToPn = new Map();
let buffer = null;
let processing = false;
let draining = false;
let flushChain = Promise.resolve();
const pending = new Map();

const status = {
  connected: false,
  groupName: GROUP_NAME,
  groupJid: groupJid || null,
  allowedSender: ALLOWED_SENDER,
  areaId: AREA_ID,
  mode: LIVE ? "live" : "dry-run",
  lastSyncAt: ingestState.lastSyncAt || null,
  lastError: null,
  processedCount: Object.keys(ingestState.processed).length,
  pendingMessages: 0,
  qrSvg: null,
};

async function saveIngestState() {
  const ids = Object.keys(ingestState.processed);
  if (ids.length > 50_000) {
    const keep = ids.slice(-40_000);
    ingestState.processed = Object.fromEntries(keep.map((id) => [id, ingestState.processed[id]]));
  }
  await writeJson(stateFile, ingestState);
  status.processedCount = Object.keys(ingestState.processed).length;
}

function extractText(msg) {
  const m = msg?.message || {};
  return String(
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    "",
  ).trim();
}

function resolveSenderPn(msg) {
  const raw = String(msg?.key?.participant || msg?.key?.remoteJid || "");
  const at = raw.indexOf("@");
  if (at < 0) return null;
  const user = raw.slice(0, at).split(":")[0];
  const domain = raw.slice(at + 1).split(":")[0];
  if (domain === "lid") {
    const mapped = lidToPn.get(user);
    return mapped ? `${mapped}@s.whatsapp.net` : null;
  }
  if (domain === "s.whatsapp.net" || domain === "c.us") {
    return `${normalizePhone(user)}@s.whatsapp.net`;
  }
  return null;
}

function updateLidMap(metadata) {
  if (!metadata?.participants) return;
  for (const p of metadata.participants) {
    const pn = p.phoneNumber || (String(p.id || "").endsWith("@s.whatsapp.net") ? p.id : "");
    const lid = p.lid || (String(p.id || "").endsWith("@lid") ? p.id : "");
    const pnBare = normalizePhone(String(pn).split("@")[0]);
    const lidBare = String(lid).split("@")[0];
    if (pnBare && lidBare) lidToPn.set(lidBare, pnBare);
  }
}

async function resolveGroup(sock) {
  const groups = await sock.groupFetchAllParticipating();
  const found = Object.values(groups).find((g) => String(g.subject || "").trim() === GROUP_NAME);
  if (!found) {
    status.lastError = `Grup "${GROUP_NAME}" tidak ditemukan pada akun yang login`;
    console.log(status.lastError);
    return;
  }
  groupJid = found.id;
  status.groupJid = groupJid;
  status.lastError = null;
  updateLidMap(found);
  await writeJson(configFile, { groupJid, groupName: GROUP_NAME });
  console.log(`Grup terhubung: ${GROUP_NAME}`);
}

function ticketKey(text) {
  return text.match(TICKET_RE)?.[0]?.toUpperCase() || null;
}

async function submitBatch(items) {
  const rawText = items.map((x) => x.text).join("\n");
  const first = items[0];
  const parsed = parseAll(rawText, Date.now());
  if (!parsed.length) {
    console.log(`[${status.mode}] ${items.length} pesan, 0 tiket terdeteksi`);
    return true;
  }
  const summary = parsed.map((i) => ({ ticket: i.ticket, title: i.title, openedAt: i.openedAt }));
  if (!LIVE) {
    console.log(`[dry-run] ${items.length} pesan → ${parsed.length} tiket:`, JSON.stringify(summary));
    return true;
  }
  if (!WA_API_BASE || !WA_INGEST_TOKEN) {
    status.lastError = "WA_API_BASE atau WA_INGEST_TOKEN belum diisi";
    console.log(status.lastError);
    return false;
  }
  try {
    const res = await fetch(`${WA_API_BASE}/api/ingest/whatsapp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${WA_INGEST_TOKEN}`,
      },
      body: JSON.stringify({
        sender: ALLOWED_SENDER,
        groupJid,
        messageId: first.id,
        timestamp: first.timestamp,
        rawText,
        areaId: AREA_ID,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      status.lastError = `Ingest HTTP ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}`;
      console.log(status.lastError);
      return res.status >= 400 && res.status < 500;
    }
    const body = await res.json().catch(() => ({}));
    status.lastSyncAt = Date.now();
    status.lastError = null;
    console.log(`[live] ${items.length} pesan → ${parsed.length} tiket terkirim`, JSON.stringify({ added: body.added ?? 0, updated: body.updated ?? 0 }));
    return true;
  } catch {
    status.lastError = "Gagal terhubung ke API aplikasi";
    console.log(status.lastError);
    return false;
  }
}

async function flushFrom(old) {
  if (!old?.items?.length) return;
  const items = old.items;
  const ok = await submitBatch(items);
  if (ok) {
    for (const item of items) ingestState.processed[item.id] = item.timestamp;
    await saveIngestState();
  } else {
    for (const item of items) pending.set(item.id, item);
  }
  status.pendingMessages = pending.size;
}

function scheduleFlush(old) {
  flushChain = flushChain.then(() => flushFrom(old)).catch((e) => {
    status.lastError = String(e?.message || e);
  });
  return flushChain;
}

async function flush() {
  if (!buffer) return;
  const old = buffer;
  buffer = null;
  await scheduleFlush(old);
}

function addToBuffer(item) {
  const text = item.text;
  if (!text || !TICKET_RE.test(text) && !HEADER_RE.test(text)) {
    ingestState.processed[item.id] = item.timestamp;
    return;
  }
  const key = ticketKey(text);
  if (buffer) {
    const expired = item.timestamp - buffer.lastAt > WINDOW_MS;
    const newHeader = HEADER_RE.test(text);
    const switched = newHeader && !!buffer.key && !!key && buffer.key !== key;
    const tooBig = buffer.items.length >= MAX_BUFFER_MSGS || buffer.chars + text.length > MAX_BUFFER_CHARS;
    if (expired || switched || tooBig) {
      const old = buffer;
      buffer = null;
      void scheduleFlush(old);
    }
  }
  if (!buffer) buffer = { items: [], chars: 0, key, lastAt: item.timestamp };
  buffer.items.push(item);
  buffer.chars += text.length;
  buffer.lastAt = Math.max(buffer.lastAt, item.timestamp);
  if (buffer.key && key) buffer.key = key;
  if (CLOSE_RE.test(text.trim())) void flush();
}

async function drain() {
  if (draining) return;
  draining = true;
  try {
    const list = [...pending.values()].sort((a, b) => a.timestamp - b.timestamp);
    pending.clear();
    for (const item of list) {
      if (ingestState.processed[item.id]) continue;
      addToBuffer(item);
    }
    if (status.mode === "live") await flush();
  } finally {
    draining = false;
  }
}

function enqueue(messages) {
  for (const msg of messages) {
    const id = msg?.key?.id;
    if (!id || ingestState.processed[id] || pending.has(id)) continue;
    if (groupJid && msg?.key?.remoteJid !== groupJid) continue;
    const sender = resolveSenderPn(msg);
    if (sender !== ALLOWED_SENDER) continue;
    const ts = Number(msg.messageTimestamp || Date.now()) * 1000;
    const cutoff = BACKFILL_DAYS > 0 ? Date.now() - BACKFILL_DAYS * 86_400_000 : Date.now() - 3_600_000;
    if (ts < cutoff) {
      ingestState.processed[id] = ts;
      continue;
    }
    const text = extractText(msg);
    if (!text) {
      ingestState.processed[id] = ts;
      continue;
    }
    pending.set(id, { id, timestamp: ts, text });
  }
  status.pendingMessages = pending.size;
  if (!processing) {
    processing = true;
    void drain().finally(() => { processing = false; });
  }
}

setInterval(() => {
  if (buffer && status.mode === "live") void flush();
}, FLUSH_MS).unref();

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "GET" && url.pathname === "/qr") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="id"><meta charset="utf-8"><title>Login WhatsApp</title>
      <style>body{font-family:system-ui;background:#111;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}
      .box{background:#1c1c1e;padding:24px;border-radius:16px;text-align:center;max-width:360px}svg{background:#fff;padding:12px;border-radius:12px}</style>
      <div class="box"><h2>Scan QR WhatsApp</h2><div id="q">${status.connected ? "Sudah terhubung." : "Menunggu QR…"}</div>
      <script>setInterval(async()=>{const s=await fetch('/status').then(r=>r.json());if(s.qrSvg)document.getElementById('q').innerHTML=s.qrSvg;else if(s.connected)document.getElementById('q').textContent='Sudah terhubung.';},2500);</script></div></html>`);
    return;
  }
  if (req.method === "GET" && url.pathname === "/status") {
    const { qrSvg, ...publicStatus } = status;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(publicStatus));
    return;
  }
  if (req.method === "GET" && url.pathname === "/qr.svg") {
    res.writeHead(200, { "content-type": "image/svg+xml" });
    res.end(status.qrSvg || "");
    return;
  }
  if (req.method === "POST" && url.pathname === "/sync") {
    const token = String(req.headers["x-collector-token"] || "");
    if (!WA_COLLECTOR_TOKEN || !safeEqual(token, WA_COLLECTOR_TOKEN)) {
      res.writeHead(401); res.end("Unauthorized"); return;
    }
    await drain();
    if (buffer) await flush();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, lastSyncAt: status.lastSyncAt }));
    return;
  }
  res.writeHead(404); res.end("Not found");
});

async function main() {
  if (LIVE && (!WA_API_BASE || !WA_INGEST_TOKEN)) {
    throw new Error("Mode --live wajib mengisi WA_API_BASE dan WA_INGEST_TOKEN");
  }
  await fs.mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
  const { state, saveCreds } = await useEncryptedAuthState(STATE_DIR, STATE_KEY);
  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: Browsers.ubuntu("Chrome"),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    logger: pino({ level: "silent" }),
  });

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
    if (qr) {
      status.qrSvg = await QRCode.toString(qr, { type: "svg", margin: 1 }).catch(() => null);
      console.log(`Scan QR di http://127.0.0.1:${STATUS_PORT}/qr`);
    }
    if (connection === "open") {
      status.connected = true;
      status.qrSvg = null;
      status.lastError = null;
      await resolveGroup(sock).catch((e) => { status.lastError = String(e?.message || e); });
      if (groupJid) {
        await sock.groupMetadata(groupJid).then(updateLidMap).catch(() => {});
      }
      await drain();
    }
    if (connection === "close") {
      status.connected = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        status.lastError = "Sesi WhatsApp logout. Hapus folder state lalu scan QR ulang.";
        console.log(status.lastError);
        return;
      }
      status.lastError = `Koneksi WhatsApp terputus (${code ?? "unknown"}). Menunggu sambungan ulang otomatis…`;
      console.log(status.lastError);
    }
  });

  sock.ev.on("groups.upsert", (groups) => { for (const g of groups) updateLidMap(g); });
  sock.ev.on("groups.update", async (updates) => {
    if (groupJid && updates.some((u) => u.id === groupJid)) {
      await sock.groupMetadata(groupJid).then(updateLidMap).catch(() => {});
    }
  });
  sock.ev.on("messages.upsert", ({ messages, type }) => {
    if (type === "notify" || type === "append") enqueue(messages);
  });

}

server.listen(STATUS_PORT, "127.0.0.1", () => {
  console.log(`Collector siap (${status.mode}). Pantauan: ${GROUP_NAME} ← ${ALLOWED_SENDER} → ${AREA_ID}`);
});

main().catch((e) => {
  console.error(`Collector gagal: ${e?.message || e}`);
  process.exit(1);
});
