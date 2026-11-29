// Collects the colours actually used by the sprites into one palette, writes
// it as art-src/capybara.gpl (LibreSprite: Palette menu -> Load palette), and
// with --apply snaps the sheets themselves to it.
//
//   node tools/palette.js            # just write the palette
//   node tools/palette.js --apply    # ...and repaint the sheets with it
//
// Sheets imported separately drift apart by a unit or two per channel, which
// is invisible on screen but makes drawing by palette awkward.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'sprites');
const apply = process.argv.includes('--apply');
const MERGE = 30;   // colours closer than this (sum of channel differences) are one
const MIN_USE = 8;  // a handful of pixels is import noise, not a colour

const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.png'));
const sheets = files.map(f => ({ file: f, png: PNG.sync.read(fs.readFileSync(path.join(dir, f))) }));

const counts = new Map();
for (const { png } of sheets) {
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i + 3] < 200) continue;
    const key = (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
}

const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const rgb = key => [(key >> 16) & 255, (key >> 8) & 255, key & 255];

// Greedy clustering from the most used colour down: popular colours become
// the palette, rare neighbours fold into them.
const clusters = [];
for (const [key, n] of [...counts].sort((a, b) => b[1] - a[1])) {
  const c = rgb(key);
  const near = clusters.find(p => dist(p.rgb, c) < MERGE);
  if (near) { near.n += n; continue; }
  clusters.push({ rgb: c, n });
}
const palette = clusters.filter(p => p.n >= MIN_USE);
const dropped = clusters.length - palette.length;
if (dropped) console.log(`отброшено как шум: ${dropped} цветов (меньше ${MIN_USE} пикселей)`);
const luma = c => c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1;
palette.sort((a, b) => luma(a.rgb) - luma(b.rgb));

const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
const lines = ['GIMP Palette', 'Name: Capybara', 'Columns: 8', '#'];
for (const p of palette) lines.push(`${p.rgb.map(v => String(v).padStart(3)).join(' ')}\t${hex(p.rgb)}`);
fs.writeFileSync(path.join(root, 'art-src', 'capybara.gpl'), lines.join('\n') + '\n');
console.log(`${palette.length} цветов -> art-src/capybara.gpl`);
console.log(palette.map(p => `${hex(p.rgb)} ${p.n}`).join('  '));

if (!apply) {
  console.log('(--apply, чтобы привести сами листы к этой палитре)');
  process.exit(0);
}

for (const { file, png } of sheets) {
  let changed = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i + 3] < 200) continue;
    const c = [png.data[i], png.data[i + 1], png.data[i + 2]];
    let best = palette[0], bestD = Infinity;
    for (const p of palette) { const d = dist(p.rgb, c); if (d < bestD) { bestD = d; best = p; } }
    if (bestD === 0) continue;
    png.data[i] = best.rgb[0]; png.data[i + 1] = best.rgb[1]; png.data[i + 2] = best.rgb[2];
    changed++;
  }
  fs.writeFileSync(path.join(dir, file), PNG.sync.write(png));
  console.log(`${file}: перекрашено ${changed} пикселей`);
}
