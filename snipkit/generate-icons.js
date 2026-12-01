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

// Draw a simple camera-style icon:
// violet background, white rounded lens circle, white body outline
function getPixel(x, y, size) {
  const cx = size / 2;
  const cy = size / 2;
  const margin = size * 0.08;

  // Rounded background — always violet
  const bgR = 124, bgG = 58, bgB = 237;

  if (size <= 16) {
    // At 16px: simple violet with white dot in center
    const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
    const dotR = size * 0.22;
    if (dist < dotR) return [255, 255, 255, 255];
    return [bgR, bgG, bgB, 255];
  }

  // Camera body: slightly inset rounded rect
  const bodyPad = size * 0.12;
  const inBody = x >= bodyPad && x < size - bodyPad && y >= bodyPad + size * 0.1 && y < size - bodyPad;

  if (!inBody) return [bgR, bgG, bgB, 255];

  // Viewfinder bump (top center notch)
  const bumpW = size * 0.18;
  const bumpH = size * 0.12;
  const inBump = Math.abs(x - cx) < bumpW / 2 && y >= bodyPad && y < bodyPad + size * 0.1 + bumpH;

  // Lens circle
  const lensR = size * 0.22;
  const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
  const inLensOuter = dist < lensR;
  const inLensInner = dist < lensR * 0.6;

  if (inBump) return [255, 255, 255, 255];
  if (inLensInner) return [180, 120, 255, 255]; // inner lens (purple tint)
  if (inLensOuter) return [255, 255, 255, 255]; // lens ring (white)
  return [255, 255, 255, 200]; // camera body (semi-white)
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
