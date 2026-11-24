// ساخت آیکون‌های PWA بدون وابستگی خارجی — PNG خالص با zlib.
// اجرا: bun scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL('../public/icons/', import.meta.url);
mkdirSync(OUT, { recursive: true });

/* ---------- PNG encoder ---------- */

const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- geometry helpers ---------- */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];

// فاصلهٔ علامت‌دار تا مستطیل گرد (منفی = داخل)
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/* ---------- icon drawing ---------- */

const BG_TOP = [45, 32, 58];
const BG_BOTTOM = [23, 16, 31];
const ACCENT_HI = [255, 168, 70];
const ACCENT_LO = [212, 83, 12];

function drawIcon(size, { radiusRatio, contentRatio }) {
  const SS = 3; // supersampling
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * radiusRatio;
  const cx = size / 2;
  const cy = size / 2;
  // ابعاد دمبل متناسب با contentRatio
  const barHalfW = size * 0.3 * contentRatio;
  const barHalfH = size * 0.052 * contentRatio;
  const plateHalfW = size * 0.055 * contentRatio;
  const plateHalfH = size * 0.17 * contentRatio;
  const plateDx = size * 0.275 * contentRatio;
  const outerHalfW = size * 0.042 * contentRatio;
  const outerHalfH = size * 0.115 * contentRatio;
  const outerDx = size * 0.365 * contentRatio;
  const smallR = size * 0.03 * contentRatio;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgA = 0;
      let glyphA = 0;
      let glyphR = 0;
      let glyphG = 0;
      let glyphB = 0;

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;

          // پس‌زمینه
          const dBg = sdRoundRect(px, py, cx, cy, size / 2, size / 2, radius);
          const bgCov = clamp01(0.5 - dBg);
          bgA += bgCov;

          if (bgCov <= 0) continue;

          // تیر میانی
          const dBar = sdRoundRect(px, py, cx, cy, barHalfW, barHalfH, barHalfH);
          // صفحهٔ بیرونی، صفحهٔ داخلی، وزنهٔ کوچک (قرینه در دو طرف)
          let dGlyph = dBar;
          for (const sign of [-1, 1]) {
            dGlyph = Math.min(
              dGlyph,
              sdRoundRect(px, py, cx + sign * plateDx, cy, plateHalfW, plateHalfH, plateHalfW * 0.8),
              sdRoundRect(px, py, cx + sign * outerDx, cy, outerHalfW, outerHalfH, outerHalfW * 0.8),
              sdRoundRect(px, py, cx + sign * (outerDx + smallR * 1.4), cy, smallR, smallR, smallR),
            );
          }
          const gCov = clamp01(0.5 - dGlyph);
          if (gCov <= 0) continue;

          // رنگ دمبل: گرادیان نارنجی از چپ به راست + کمی روشن‌تر در بالا
          const t = clamp01((px / size) * 0.65 + (py / size) * 0.35);
          const col = mix(ACCENT_HI, ACCENT_LO, t);
          glyphA += gCov;
          glyphR += col[0] * gCov;
          glyphG += col[1] * gCov;
          glyphB += col[2] * gCov;
        }
      }

      const samples = SS * SS;
      const a = bgA / samples;
      const i = (y * size + x) * 4;
      if (a <= 0) continue;

      // پس‌زمینه: گرادیان عمودی
      let bg = mix(BG_TOP, BG_BOTTOM, clamp01(y / size));
      // هالهٔ نارنجی ملایم پشت دمبل
      const dist = Math.hypot((x + 0.5 - cx) / size, (y + 0.5 - cy) / size);
      const glow = clamp01(1 - dist / 0.42) * 0.22;
      bg = mix(bg, ACCENT_LO, glow);

      const ga = Math.min(glyphA / samples, a);
      const out = ga > 0
        ? mix(bg, [glyphR / glyphA, glyphG / glyphA, glyphB / glyphA], ga / a)
        : bg;

      rgba[i] = Math.round(out[0]);
      rgba[i + 1] = Math.round(out[1]);
      rgba[i + 2] = Math.round(out[2]);
      rgba[i + 3] = Math.round(a * 255);
    }
  }
  return encodePng(size, size, rgba);
}

const targets = [
  { file: 'icon-192.png', size: 192, radiusRatio: 0.23, contentRatio: 1 },
  { file: 'icon-512.png', size: 512, radiusRatio: 0.23, contentRatio: 1 },
  { file: 'icon-maskable-512.png', size: 512, radiusRatio: 0, contentRatio: 0.72 },
  { file: 'apple-touch-icon.png', size: 180, radiusRatio: 0, contentRatio: 1 },
];

for (const t of targets) {
  const png = drawIcon(t.size, t);
  writeFileSync(new URL(t.file, OUT), png);
  console.log(`${t.file} — ${t.size}×${t.size} — ${png.length} bytes`);
}
