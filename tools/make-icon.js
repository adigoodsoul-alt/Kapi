// Builds build/icon.ico out of the idle sprite: the application icon, the
// installer icon and the shortcut icon are all the capybara herself.
//
//   node tools/make-icon.js
//
// The .ico holds PNG images (Vista and newer read them), scaled with whole
// pixels so the icon stays pixel art at every size.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'sprites', 'manifest.json'), 'utf8'));
const anim = manifest.animations.idle_calm;
const sheet = PNG.sync.read(fs.readFileSync(path.join(root, 'sprites', anim.file || 'idle_calm.png')));
const fw = sheet.width / anim.frames, fh = sheet.height;

// Trim the frame to the animal, so she is not lost in empty canvas.
let x0 = fw, x1 = -1, y0 = fh, y1 = -1;
for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
  if (sheet.data[(y * sheet.width + x) * 4 + 3] < 128) continue;
  if (x < x0) x0 = x; if (x > x1) x1 = x;
  if (y < y0) y0 = y; if (y > y1) y1 = y;
}
const w = x1 - x0 + 1, h = y1 - y0 + 1;

function render(size) {
  const scale = Math.max(1, Math.floor(Math.min(size / w, size / h)));
  const out = new PNG({ width: size, height: size });
  const ox = Math.round((size - w * scale) / 2), oy = Math.round((size - h * scale) / 2);
  for (let y = 0; y < h * scale; y++) for (let x = 0; x < w * scale; x++) {
    const s = ((y0 + Math.floor(y / scale)) * sheet.width + x0 + Math.floor(x / scale)) * 4;
    if (sheet.data[s + 3] < 128) continue;
    const d = ((y + oy) * size + x + ox) * 4;
    if (d < 0 || d + 3 >= out.data.length) continue;
    out.data[d] = sheet.data[s]; out.data[d + 1] = sheet.data[s + 1];
    out.data[d + 2] = sheet.data[s + 2]; out.data[d + 3] = 255;
  }
  return PNG.sync.write(out);
}

const images = SIZES.map(size => ({ size, png: render(size) }));
const header = Buffer.alloc(6 + images.length * 16);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);              // 1 = icon
header.writeUInt16LE(images.length, 4);
let offset = header.length;
images.forEach(({ size, png }, i) => {
  const e = 6 + i * 16;
  header.writeUInt8(size >= 256 ? 0 : size, e);      // 0 means 256
  header.writeUInt8(size >= 256 ? 0 : size, e + 1);
  header.writeUInt8(0, e + 2);           // palette size
  header.writeUInt8(0, e + 3);           // reserved
  header.writeUInt16LE(1, e + 4);        // colour planes
  header.writeUInt16LE(32, e + 6);       // bits per pixel
  header.writeUInt32LE(png.length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += png.length;
});

const dir = path.join(root, 'build');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, 'icon.ico');
fs.writeFileSync(file, Buffer.concat([header, ...images.map(i => i.png)]));
console.log(`${file} — размеры ${SIZES.join(', ')} из ${anim.file || 'idle_calm.png'} (${w}x${h})`);
