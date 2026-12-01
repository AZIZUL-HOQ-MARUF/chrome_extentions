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

// Teal background with a white speaker and one sound wave
function getPixel(x, y, size) {
  const u = (x + 0.5) / size, v = (y + 0.5) / size;
  const dy = Math.abs(v - 0.5);
  const box = u >= 0.2 && u < 0.36 && dy < 0.1;
  const cone = u >= 0.36 && u < 0.56 && dy < 0.1 + (u - 0.36) / 0.2 * 0.18;
  const r = Math.hypot(u - 0.56, v - 0.5);
  const wave = u > 0.62 && r > 0.2 && r < 0.28 && size > 16;
  return box || cone || wave ? [255, 255, 255, 255] : [13, 148, 136, 255];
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
