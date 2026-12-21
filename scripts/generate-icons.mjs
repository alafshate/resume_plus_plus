import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
const chunk = (name, data) => {
  const type = Buffer.from(name),
    size = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([size, type, data, crc]);
};
// Rounded tile, a sheet of paper, one text rule, and the "++" mark.
const rounded = (x, y, [left, top, right, bottom], radius) => {
  if (x < left || x > right || y < top || y > bottom) return false;
  const dx = Math.max(left + radius - x, x - (right - radius), 0),
    dy = Math.max(top + radius - y, y - (bottom - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
};
const plus = (x, y, cx, cy) =>
  (Math.abs(x - cx) <= 7 && Math.abs(y - cy) <= 24) ||
  (Math.abs(y - cy) <= 7 && Math.abs(x - cx) <= 24);
const TILE = [36, 86, 200],
  PAPER = [255, 255, 255],
  RULE = [186, 200, 232];
const color = (x, y) => {
  if (!rounded(x, y, [0, 0, 256, 256], 54)) return null;
  if (!rounded(x, y, [58, 36, 198, 220], 12)) return TILE;
  if (plus(x, y, 100, 150) || plus(x, y, 157, 150)) return TILE;
  if (rounded(x, y, [78, 66, 178, 78], 5) || rounded(x, y, [78, 92, 146, 102], 5)) return RULE;
  return PAPER;
};
const pixels = Buffer.alloc((256 * 4 + 1) * 256);
for (let y = 0; y < 256; y++)
  for (let x = 0; x < 256; x++) {
    const sum = [0, 0, 0];
    let a = 0;
    for (let sy = 0; sy < 4; sy++)
      for (let sx = 0; sx < 4; sx++) {
        const sample = color(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4);
        if (!sample) continue;
        sample.forEach((value, i) => (sum[i] += value));
        a++;
      }
    const offset = y * (256 * 4 + 1) + 1 + x * 4;
    if (a) {
      sum.forEach((value, i) => (pixels[offset + i] = value / a));
      pixels[offset + 3] = (255 * a) / 16;
    }
  }
const header = Buffer.alloc(13);
header.writeUInt32BE(256);
header.writeUInt32BE(256, 4);
header[8] = 8;
header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(pixels)),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync(new URL('../src-tauri/icons/', import.meta.url), { recursive: true });
writeFileSync(new URL('../src-tauri/icons/icon.png', import.meta.url), png);
const ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
writeFileSync(new URL('../src-tauri/icons/icon.ico', import.meta.url), Buffer.concat([ico, png]));
console.log('Generated resume++ PNG and Windows ICO.');
