#!/usr/bin/env node
/**
 * Memverifikasi tidak ada class CSS mati di app/ dan components/.
 * Exit code 0 bila bersih, 1 bila ditemukan class CSS yang tidak dipakai di TSX/TS.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SCAN_DIRS = ["app", "components"];

// Prefix class yang dibentuk secara dinamis melalui template literal di TSX
// (mis. `t-${tone}`, `b-${tone}`, `tier-${t.tier}`, `status-${...}`, `tone-${...}`, `is-${kind}`).
const DYNAMIC_PREFIXES = ["t-", "b-", "bd-", "tier-", "status-", "tone-"];
const DYNAMIC_EXACT = new Set(["is-sla", "is-productivity", "is-combined", "is-weak"]);

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

/**
 * Ekstrak semua nama class CSS hanya dari bagian selector (mengabaikan blok deklarasi,
 * komentar, string, dan @keyframes).
 */
function extractCssClasses(css) {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const classes = new Set();

  let i = 0;
  const n = noComments.length;

  function parseBlock(inAtRuleWrapper) {
    let buf = "";
    while (i < n) {
      const ch = noComments[i];
      if (ch === "'" || ch === '"') {
        const quote = ch;
        buf += noComments[i++];
        while (i < n && noComments[i] !== quote) {
          if (noComments[i] === "\\") buf += noComments[i++];
          if (i < n) buf += noComments[i++];
        }
        if (i < n) buf += noComments[i++];
        continue;
      }
      if (ch === "{") {
        i++;
        const header = buf.trim();
        buf = "";
        if (header.startsWith("@keyframes") || header.startsWith("@-webkit-keyframes")) {
          // Lewati seluruh blok keyframes.
          skipBracedBlock();
        } else if (
          header.startsWith("@media") ||
          header.startsWith("@supports") ||
          header.startsWith("@layer") ||
          header.startsWith("@container")
        ) {
          parseBlock(true);
        } else {
          // Selector normal: ekstrak .class-name dari header, lalu lewati blok deklarasi.
          collectClassesFromSelector(header, classes);
          skipBracedBlock();
        }
        continue;
      }
      if (ch === "}") {
        i++;
        if (inAtRuleWrapper) return;
        buf = "";
        continue;
      }
      if (ch === ";") {
        // At-rule satu baris seperti @import / @charset.
        i++;
        buf = "";
        continue;
      }
      buf += noComments[i++];
    }
  }

  function skipBracedBlock() {
    let depth = 1;
    while (i < n && depth > 0) {
      const ch = noComments[i++];
      if (ch === "'" || ch === '"') {
        const quote = ch;
        while (i < n && noComments[i] !== quote) {
          if (noComments[i] === "\\") i++;
          i++;
        }
        if (i < n) i++;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
      }
    }
  }

  parseBlock(false);
  return classes;
}

function collectClassesFromSelector(selector, out) {
  // Hapus isi string/attribute selector [...] agar tidak salah tangkap titik di dalam nilai atribut.
  const cleaned = selector.replace(/\[[^\]]*\]/g, "");
  const re = /\.([A-Za-z_][A-Za-z0-9_-]*)/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    out.add(m[1]);
  }
}

const cssFiles = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d), [".css"]));
const codeFiles = SCAN_DIRS.flatMap((d) => walk(path.join(ROOT, d), [".ts", ".tsx"]));
const codeBlob = codeFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n");

function isClassUsed(cls) {
  if (DYNAMIC_EXACT.has(cls)) return true;
  if (DYNAMIC_PREFIXES.some((p) => cls.startsWith(p))) return true;
  const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`);
  return re.test(codeBlob);
}

let deadTotal = 0;
for (const file of cssFiles) {
  const rel = path.relative(ROOT, file);
  const css = fs.readFileSync(file, "utf8");
  const classes = [...extractCssClasses(css)].sort();
  const dead = classes.filter((cls) => !isClassUsed(cls));
  if (dead.length) {
    deadTotal += dead.length;
    console.error(`[DEAD] ${rel} (${dead.length}):`);
    for (const cls of dead) console.error(`  .${cls}`);
  } else {
    console.log(`[OK]   ${rel} (${classes.length} classes checked, 0 dead)`);
  }
}

if (deadTotal > 0) {
  console.error(`\nDitemukan ${deadTotal} class CSS mati.`);
  process.exit(1);
}
console.log("\nVerifikasi CSS bersih: 0 class mati.");
