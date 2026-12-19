// Membuat ulang ikon PNG PWA (oranye FiberStar + trident putih) tanpa dependensi.
// Bentuk diambil dari public/icon.svg, digambar raster lalu ditulis sebagai PNG.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";

const BG = [234, 88, 12];   // #ea580c
const FG = [255, 255, 255]; // putih, sama dengan icon.svg

const VIEW = 512;
const STROKE = 32;
const HALF = STROKE / 2;

const STEM = { x1: 256, y1: 92, x2: 256, y2: 420 };
const ARMS = [
  { x1: 132, y1: 152, x2: 132, y2: 212 },
  { x1: 380, y1: 152, x2: 380, y2: 212 },
];
const ARROWS = [
  { x1: 256, y1: 92, x2: 222, y2: 134 },
  { x1: 256, y1: 92, x2: 290, y2: 134 },
  { x1: 132, y1: 152, x2: 104, y2: 188 },
  { x1: 132, y1: 152, x2: 160, y2: 188 },
  { x1: 380, y1: 152, x2: 352, y2: 188 },
  { x1: 380, y1: 152, x2: 408, y2: 188 },
];

// Cangkir: busur elips dari kiri (132,212) lewat bawah (256,308) ke kanan (380,212).
const CUP = { cx: 256, cy: 212, rx: 124, ry: 96, steps: 64 };
const CUP_SEGMENTS = [];
for (let i = 0; i < CUP.steps; i++) {
  const a0 = (Math.PI * i) / CUP.steps;
  const a1 = (Math.PI * (i + 1)) / CUP.steps;
  CUP_SEGMENTS.push({
    x1: CUP.cx - CUP.rx * Math.cos(a0),
    y1: CUP.cy + CUP.ry * Math.sin(a0),
    x2: CUP.cx - CUP.rx * Math.cos(a1),
    y2: CUP.cy + CUP.ry * Math.sin(a1),
  });
}

const SHAPES = [STEM, ...ARMS, ...ARROWS, ...CUP_SEGMENTS];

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
  for (const s of SHAPES) d = Math.min(d, distToSeg(x, y, s));
  return d;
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
          cover += Math.max(0, Math.min(1, (HALF + 0.5 * scale - inkAt(sx, sy)) / scale));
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
