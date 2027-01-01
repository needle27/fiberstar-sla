// Membuat ulang ikon PNG PWA (oranye Trident + trident putih) tanpa dependensi.
// Bentuk mengikuti public/icon.svg, digambar raster lalu ditulis sebagai PNG.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const BG = [241, 90, 36];    // #f15a24
const FG = [255, 255, 255];  // putih, sama dengan icon.svg

const VIEW = 512;
const STROKE = 56;
const HALF = STROKE / 2;

const SEGMENTS = [
  { x1: 256, y1: 140, x2: 256, y2: 430 },
  { x1: 132, y1: 170, x2: 132, y2: 220 },
  { x1: 380, y1: 170, x2: 380, y2: 220 },
];

function addCubic(p0, p1, p2, p3, steps = 24) {
  let prev = p0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
    const y = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
    SEGMENTS.push({ x1: prev[0], y1: prev[1], x2: x, y2: y });
    prev = [x, y];
  }
}

addCubic([132, 220], [132, 305], [190, 330], [256, 330]);
addCubic([256, 330], [322, 330], [380, 305], [380, 220]);

const TRIANGLES = [
  [[256, 60], [328, 164], [184, 164]],
  [[132, 96], [200, 192], [64, 192]],
  [[380, 96], [448, 192], [312, 192]],
];

function distToSeg(px, py, s) {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - s.x1) * dx + (py - s.y1) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

function inkAt(x, y) {
  let d = Infinity;
  for (const s of SEGMENTS) d = Math.min(d, distToSeg(x, y, s));
  return d;
}

function insideTriangle(px, py, tri) {
  const [[x1, y1], [x2, y2], [x3, y3]] = tri;
  const d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  const d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3);
  const d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

function isFilled(x, y) {
  return TRIANGLES.some((tri) => insideTriangle(x, y, tri));
}

function render(size) {
  const scale = VIEW / size;
  const pixels = Buffer.alloc(size * size * 3);
  // Supersampel 2x2 agar tepi lengkung halus di ukuran kecil (180, 192).
  const samples = [-0.25, 0.25];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let cover = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const sx = (x + 0.5 + ox) * scale;
          const sy = (y + 0.5 + oy) * scale;
          const strokeInk = Math.max(0, Math.min(1, (HALF + 0.5 * scale - inkAt(sx, sy)) / scale));
          const fillInk = isFilled(sx, sy) ? 1 : 0;
          cover += Math.max(strokeInk, fillInk);
        }
      }
      const ink = cover / 4;
      const i = (y * size + x) * 3;
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(BG[c] + (FG[c] - BG[c]) * ink);
    }
  }
  return pixels;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(pixels, size) {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: none
    pixels.copy(raw, y * stride + 1, y * size * 3, (y + 1) * size * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const targets = [
  ["public/apple-touch-icon.png", 180],
  ["public/icon-192.png", 192],
  ["public/icon-512.png", 512],
];

for (const [file, size] of targets) {
  writeFileSync(file, png(render(size), size));
  console.log(`wrote ${file} (${size}x${size})`);
}
