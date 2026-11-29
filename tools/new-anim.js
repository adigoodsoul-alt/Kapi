// Makes a starting point for an animation that is not drawn yet: a strip of
// N identical frames, each holding an existing pose, on a common canvas.
// Open it in LibreSprite (Ctrl+Alt+I, Import Sprite Sheet), redraw the frames,
// export back over sprites/<name>.png (Ctrl+Alt+E, Horizontal strip, Trim off).
//
//   node tools/new-anim.js groom 4 --from sit.png:4
//   node tools/new-anim.js climb 4 --from idle_calm.png:1 --size 60x48
//
// The pose is placed centred horizontally and on the bottom edge, because
// that is where the engine's anchor is (centre of the frame's bottom edge).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const args = process.argv.slice(2);
const flags = {}, positional = [];
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i];
  else positional.push(args[i]);
}
const [name, countArg] = positional;
const frames = Number(countArg);
const from = flags.from ?? 'idle_calm.png:1';
const [size, sizeH] = (flags.size ?? '72x44').split('x').map(Number);
if (!name || !(frames > 0)) {
  console.error('usage: node tools/new-anim.js <name> <frames> [--from sheet.png:frame] [--size 72x44]');
  process.exit(2);
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [file, frameNo] = from.split(':');
const src = PNG.sync.read(fs.readFileSync(path.join(root, 'sprites', file)));
const outDir = path.join(root, 'drafts');
fs.mkdirSync(outDir, { recursive: true });

// The source sheet's frame width is its width divided by however many frames
// it holds; ask the manifest instead of guessing.
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'sprites', 'manifest.json'), 'utf8'));
const anim = Object.entries(manifest.animations)
  .find(([key, a]) => !a.variants && (a.file ?? `${key}.png`) === file)?.[1];
if (!anim) { console.error(`не нашёл ${file} в манифесте — укажите лист, который в нём есть`); process.exit(1); }
const fw = src.width / anim.frames;
const fi = Math.min(Math.max(Number(frameNo || 1), 1), anim.frames) - 1;

const out = new PNG({ width: size * frames, height: sizeH });
const offX = Math.round((size - fw) / 2), offY = sizeH - src.height;
for (let f = 0; f < frames; f++) {
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < fw; x++) {
      const s = ((y * src.width) + fi * fw + x) * 4;
      const d = ((y + offY) * out.width + f * size + offX + x) * 4;
      if (offY + y < 0 || offX + x < 0 || offX + x >= size) continue;
      out.data.set(src.data.subarray(s, s + 4), d);
    }
  }
}
fs.writeFileSync(path.join(outDir, `${name}.png`), PNG.sync.write(out));
console.log(`drafts/${name}.png — ${frames} кадров ${size}x${sizeH}, поза из ${file} (кадр ${fi + 1})`);
