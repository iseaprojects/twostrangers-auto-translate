/*
 * Generates the extension icons (16/32/48/128) without any image dependency:
 * a tiny software rasteriser + PNG encoder on top of node:zlib.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'extension', 'icons');

/* ------------------------------------------------------------- geometry -- */

function roundedRect(px, py, x, y, w, h, r) {
  const cx = Math.max(x + r, Math.min(px, x + w - r));
  const cy = Math.max(y + r, Math.min(py, y + h - r));
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= r * r;
}

function triangle(px, py, ax, ay, bx, by, cx, cy) {
  const s = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
  const t = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const u = (cx - bx) * (py - by) - (cy - by) * (px - bx);
  return (s >= 0 && t >= 0 && u >= 0) || (s <= 0 && t <= 0 && u <= 0);
}

function inside(px, py) {
  // background plate
  if (!roundedRect(px, py, 0, 0, 128, 128, 30)) return null;
  // back bubble (cream) + tail
  if (
    roundedRect(px, py, 18, 22, 58, 36, 11) ||
    triangle(px, py, 26, 54, 26, 70, 44, 57)
  ) {
    return 'cream';
  }
  // front bubble (yellow) + tail
  if (
    roundedRect(px, py, 46, 54, 62, 40, 12) ||
    triangle(px, py, 96, 90, 96, 106, 80, 92)
  ) {
    return 'yellow';
  }
  // text lines inside the bubbles
  if (
    roundedRect(px, py, 27, 31, 38, 5, 2.5) ||
    roundedRect(px, py, 27, 42, 24, 5, 2.5) ||
    roundedRect(px, py, 57, 64, 40, 5, 2.5) ||
    roundedRect(px, py, 57, 77, 26, 5, 2.5)
  ) {
    return 'ink';
  }
  return 'bg';
}

const COLORS = {
  bg: [0x3b, 0x2b, 0x21],
  cream: [0xfd, 0xf6, 0xe6],
  yellow: [0xf6, 0xc4, 0x45],
  ink: [0x3b, 0x2b, 0x21],
};

/* --------------------------------------------------------------- raster -- */

function render(size) {
  const SS = 4; // supersampling factor
  const big = size * SS;
  const acc = new Float64Array(size * size * 4);

  for (let y = 0; y < big; y++) {
    for (let x = 0; x < big; x++) {
      const px = ((x + 0.5) / big) * 128;
      const py = ((y + 0.5) / big) * 128;
      const region = inside(px, py);
      const rgb = COLORS[region] || COLORS.bg;
      const alpha = region === null ? 0 : 255;

      const tx = Math.floor(x / SS);
      const ty = Math.floor(y / SS);
      const index = (ty * size + tx) * 4;
      acc[index] += rgb[0];
      acc[index + 1] += rgb[1];
      acc[index + 2] += rgb[2];
      acc[index + 3] += alpha;
    }
  }

  const samples = SS * SS;
  const rgba = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = Math.round(acc[i * 4] / samples);
    rgba[i * 4 + 1] = Math.round(acc[i * 4 + 1] / samples);
    rgba[i * 4 + 2] = Math.round(acc[i * 4 + 2] / samples);
    rgba[i * 4 + 3] = Math.round(acc[i * 4 + 3] / samples);
  }
  return rgba;
}

/* ------------------------------------------------------------ png encode -- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ main -- */

fs.mkdirSync(OUT, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = encodePng(render(size), size);
  const file = path.join(OUT, `${size}.png`);
  fs.writeFileSync(file, png);
  console.log(`${file} (${png.length} bytes)`);
}
