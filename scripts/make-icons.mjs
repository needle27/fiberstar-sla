// Membuat ulang ikon PWA dari logo TRIDENT JKT yang asli (PNG + SVG) tanpa dependensi eksternal.
// Sumber: public/IMG_5545.jpeg (latar oranye, mark putih). Decoder JPEG di-vendor di scripts/vendor.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const require = createRequire(import.meta.url);
const decodeJpeg = require("./vendor/jpeg-decoder.cjs");

const SOURCE = "public/IMG_5545.jpeg";
const jpeg = readFileSync(SOURCE);
const image = decodeJpeg(jpeg, {
  useTArray: true,
  formatAsRGBA: true,
  tolerantDecoding: true,
  maxResolutionInMP: 20,
  maxMemoryUsageInMB: 128,
});
const src = image.data;
const sw = image.width;
const sh = image.height;

function resizeRgb(dw, dh) {
  const scaleX = sw / dw;
  const scaleY = sh / dh;
  const out = Buffer.alloc(dw * dh * 3);
  for (let y = 0; y < dh; y++) {
    const sy0 = y * scaleY;
    const sy1 = (y + 1) * scaleY;
    const y0 = Math.floor(sy0);
    const y1 = Math.ceil(sy1);
    for (let x = 0; x < dw; x++) {
      const sx0 = x * scaleX;
      const sx1 = (x + 1) * scaleX;
      const x0 = Math.floor(sx0);
      const x1 = Math.ceil(sx1);
      let r = 0, g = 0, b = 0, weight = 0;
      for (let sy = y0; sy < y1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = x0; sx < x1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const w = wx * wy;
          const i = (sy * sw + sx) * 4;
          r += src[i] * w;
          g += src[i + 1] * w;
          b += src[i + 2] * w;
          weight += w;
        }
      }
      const o = (y * dw + x) * 3;
      out[o] = Math.round(r / weight);
      out[o + 1] = Math.round(g / weight);
      out[o + 2] = Math.round(b / weight);
    }
  }
  return out;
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
  writeFileSync(file, png(resizeRgb(size, size), size));
  console.log(`wrote ${file} (${size}x${size})`);
}

// Favicon SVG memuat gambar asli sebagai data URI agar identik di semua browser.
const b64 = jpeg.toString("base64");
writeFileSync(
  "public/icon.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">\n  <image width="1024" height="1024" href="data:image/jpeg;base64,${b64}"/>\n</svg>\n`,
);
console.log("wrote public/icon.svg (embedded IMG_5545.jpeg)");
