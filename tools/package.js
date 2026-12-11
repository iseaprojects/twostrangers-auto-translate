/*
 * Builds the distributable ZIP without dependencies.
 *
 *   node tools/package.js
 *
 * Writes dist/twostrangers-auto-translate-<version>.zip with the contents of
 * extension/ at the archive root, so the file can be unzipped and loaded as an
 * unpacked extension. Uses the "store" method on purpose: the archive is small
 * and a hand-rolled ZIP writer keeps the repository dependency-free.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXTENSION = path.join(ROOT, 'extension');
const OUT_DIR = path.join(ROOT, 'dist');

const manifest = JSON.parse(fs.readFileSync(path.join(EXTENSION, 'manifest.json'), 'utf8'));
const TARGET = path.join(OUT_DIR, `twostrangers-auto-translate-${manifest.version}.zip`);
const IGNORED = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

/* ------------------------------------------------------------------- crc -- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/* ----------------------------------------------------------------- bytes -- */

const u16 = (value) => {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value & 0xffff);
  return buffer;
};

const u32 = (value) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
};

function dosStamp(date) {
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

/* ----------------------------------------------------------------- files -- */

function collect(directory, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (IGNORED.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...collect(absolute, name));
    else if (entry.isFile()) files.push({ absolute, name });
  }
  return files;
}

/* ------------------------------------------------------------------- zip -- */

function build(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const file of files) {
    const data = fs.readFileSync(file.absolute);
    const stat = fs.statSync(file.absolute);
    const name = Buffer.from(file.name, 'utf8');
    const checksum = crc32(data);
    const stamp = dosStamp(stat.mtime);

    const local = Buffer.concat([
      u32(0x04034b50),
      u16(20), // version needed
      u16(0x0800), // UTF-8 names
      u16(0), // store
      u16(stamp.time),
      u16(stamp.date),
      u32(checksum),
      u32(data.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
      data,
    ]);

    const central = Buffer.concat([
      u32(0x02014b50),
      u16(20), // version made by
      u16(20), // version needed
      u16(0x0800),
      u16(0),
      u16(stamp.time),
      u16(stamp.date),
      u32(checksum),
      u32(data.length),
      u32(data.length),
      u16(name.length),
      u16(0), // extra
      u16(0), // comment
      u16(0), // disk
      u16(0), // internal attributes
      u32(0), // external attributes
      u32(offset),
      name,
    ]);

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralDirectory = Buffer.concat(centrals);
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDirectory.length),
    u32(offset),
    u16(0),
  ]);

  return Buffer.concat([...locals, centralDirectory, end]);
}

/* ------------------------------------------------------------------ main -- */

fs.mkdirSync(OUT_DIR, { recursive: true });
const files = collect(EXTENSION).sort((a, b) => a.name.localeCompare(b.name));
const archive = build(files);
fs.writeFileSync(TARGET, archive);

const size = (archive.length / 1024).toFixed(1);
console.log(`${path.relative(ROOT, TARGET)}  ${size} KB  ${files.length} files  v${manifest.version}`);
