const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

// CRC-32 table
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

function buildIHDR(size) {
  const buf = Buffer.alloc(13);
  buf.writeUInt32BE(size, 0);
  buf.writeUInt32BE(size, 4);
  buf[8] = 8;  // bit depth
  buf[9] = 6;  // RGBA
  buf[10] = 0; // compression
  buf[11] = 0; // filter
  buf[12] = 0; // interlace
  return buf;
}

// Violet rounded square with a white capture frame and a dot. Coordinates are on a 32 x 32 grid.
const CORNER = [[-9, -4], [-9, -9], [-4, -9]]; // one corner of the frame, from the centre; mirrored for the others

function distanceToSegment(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function isWhite(x, y) {
  const u = -Math.abs(x - 16), v = -Math.abs(y - 16);
  return Math.hypot(u, v) < 3.8 || Math.min(distanceToSegment(u, v, CORNER[0], CORNER[1]), distanceToSegment(u, v, CORNER[1], CORNER[2])) < 1.5;
}

function isInside(x, y) {
  const r = 7, dx = Math.max(Math.abs(x - 16) - (16 - r), 0), dy = Math.max(Math.abs(y - 16) - (16 - r), 0);
  return Math.hypot(dx, dy) < r;
}

function getPixel(px, py, size) {
  const n = 8; // samples per side, for smooth edges
  let inside = 0, white = 0;
  for (let i = 0; i < n * n; i++) {
    const x = ((px + ((i % n) + 0.5) / n) * 32) / size, y = ((py + (Math.floor(i / n) + 0.5) / n) * 32) / size;
    if (!isInside(x, y)) continue;
    inside++;
    if (isWhite(x, y)) white++;
  }
  const mix = (c) => Math.round(c + ((255 - c) * white) / (inside || 1));
  return [mix(124), mix(58), mix(237), Math.round((255 * inside) / (n * n))];
}

function buildPixelData(size) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [0x00]; // filter: None
    for (let x = 0; x < size; x++) {
      row.push(...getPixel(x, y, size));
    }
    rows.push(Buffer.from(row));
  }
  return Buffer.concat(rows);
}

function generateIcon(size, outputPath) {
  const sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  const ihdr = makeChunk('IHDR', buildIHDR(size));
  const pixelData = buildPixelData(size);
  const compressed = zlib.deflateSync(pixelData);
  const idat = makeChunk('IDAT', compressed);
  const iend = makeChunk('IEND', Buffer.alloc(0));
  fs.writeFileSync(outputPath, Buffer.concat([sig, ihdr, idat, iend]));
  console.log(`Created ${outputPath} (${size}x${size})`);
}

const iconsDir = path.join(__dirname, 'icons');
if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir);

for (const size of [16, 32, 48, 128]) {
  generateIcon(size, path.join(iconsDir, `icon${size}.png`));
}
console.log('Done.');
