// Converts an upscaled pixel-art sheet (solid background, frames in equal
// cells, each art pixel drawn as a ~30px block) into a native-resolution
// sprite strip in the manifest format: transparent, frames in a row, equal
// width, anchor = bottom centre.
//
//   node tools/import-sheet.js <source.png> <out.png> --frames N
//        [--pick 1,2,1] [--align cell|left|right] [--grid 31.6] [--main] [--even]
//
// --frames  number of figures in the source sheet (laid out in equal cells)
// --main    keep only the biggest shape in each frame: drops props drawn
//           beside the animal (a ball, a watermelon slice)
// --even    resample each frame so that all frames cover the same area -
//           for sheets where the figure drifts in size from frame to frame.
//           Do not use where the pose itself changes size on purpose.
// --grid    source pixels per art pixel; detected when omitted. Force the
//           same value on sheets drawn at different pixel sizes so the
//           character keeps one size across animations.
// --pick    which source frames (1-based, repeats allowed) go into the output
// --align   how frames line up against each other:
//           cell   - keep the position the figure has inside its source cell
//           left   - line up rear ends (good for lie-down / sit-down)
//           right  - line up noses (good for a run cycle drawn unevenly)
//           centre - line up the middle of the figure (good for front views)
//           base   - line up the middle of what rests on the ground: the
//                    seat and paws of a sitting animal stay put while the
//                    head moves, so the silhouette's own middle is useless
// --top     line the frames up by the top of the figure instead of the
//           ground line - for a pet held up in the air, where the hand is
//           the fixed point and the feet dangle
// --feet    put every frame's own lowest pixel on the ground line - for a
//           walk cycle drawn with the body floating in some frames

import fs from 'node:fs';
import { PNG } from 'pngjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const BOOL = new Set(['--main', '--even', '--top', '--feet']);
const [srcPath, outPath] = args.filter((a, i) =>
  !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !BOOL.has(args[i - 1])));
if (!srcPath || !outPath) {
  console.error('usage: node tools/import-sheet.js <source.png> <out.png> --frames N [--pick 1,2] [--align cell|left|right] [--grid N] [--main] [--even]');
  process.exit(2);
}
const cellCount = Number(opt('frames', 0));
if (!(cellCount > 0)) { console.error('--frames N is required'); process.exit(2); }
const pick = opt('pick', '') ? opt('pick').split(',').map(n => Number(n) - 1) : [...Array(cellCount).keys()];
const align = opt('align', 'cell');
const mainOnly = args.includes('--main');
const even = args.includes('--even');
const byTop = args.includes('--top');
const byFeet = args.includes('--feet');

const src = PNG.sync.read(fs.readFileSync(srcPath));
const { width: W, height: H, data } = src;
const at = (x, y) => (y * W + x) * 4;
const dist = (i, j) => Math.abs(data[i] - data[j]) + Math.abs(data[i + 1] - data[j + 1]) + Math.abs(data[i + 2] - data[j + 2]);

// Background: median colour of the top row, then flood-filled from the edges.
// Colour alone is not enough - watermelon flesh is nearly the same red as the
// pink backdrop, and cutting it by colour punches a hole through the slice.
const bg = [0, 1, 2].map(c => {
  const v = [];
  for (let x = 0; x < W; x += 7) v.push(data[at(x, 0) + c]);
  return v.sort((a, b) => a - b)[v.length >> 1];
});
const looksBg = i => Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) < 90;
const outside = new Uint8Array(W * H);
{
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  const push = (x, y) => {
    const p = y * W + x;
    if (outside[p] || !looksBg(p * 4)) return;
    outside[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (head < tail) {
    const p = queue[head++], x = p % W, y = (p / W) | 0;
    if (x > 0) push(x - 1, y);
    if (x < W - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < H - 1) push(x, y + 1);
  }
}
// Enclosed pockets of backdrop (between an ear and the head, say) are not
// reached by the fill, so they are cut by colour instead - but only when they
// match the backdrop almost exactly, which the watermelon's red never does.
const exactBg = i => Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) < 35;
const isBg = i => outside[i >> 2] === 1 || exactBg(i);

// Content is found by background gaps, then each piece is filed under the
// cell its middle falls into. That way a nose sticking out of its cell stays
// with its own figure, and extra pieces (a ball, a "Zzz") join theirs.
const cellW = W / cellCount;
const busy = new Uint8Array(W);
for (let x = 0; x < W; x++) for (let y = 0; y < H; y += 2) if (!isBg(at(x, y))) { busy[x] = 1; break; }
const runs = [];
for (let x = 0; x < W; x++) {
  if (!busy[x]) continue;
  const last = runs[runs.length - 1];
  if (last && x - last[1] < 12) last[1] = x; else runs.push([x, x]);
}
const spans = new Array(cellCount).fill(null);
for (const [a, b] of runs) {
  if (b - a < 3) continue; // dust
  const c = Math.min(cellCount - 1, Math.floor(((a + b) / 2) / cellW));
  spans[c] = spans[c] ? [Math.min(spans[c][0], a), Math.max(spans[c][1], b)] : [a, b];
}
const empty = spans.findIndex(s => !s);
if (empty >= 0) {
  console.error(`ячейка ${empty + 1} из ${cellCount} пустая — проверьте число кадров`);
  process.exit(1);
}
const cells = spans.map(([minX, maxX], c) => {
  const x0 = Math.round(c * cellW), x1 = Math.round((c + 1) * cellW);
  let minY = H, maxY = -1;
  for (let y = 0; y < H; y++) for (let x = minX; x <= maxX; x++) {
    if (isBg(at(x, y))) continue;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { x0, x1, minX, maxX, minY, maxY, centre: (x0 + x1) / 2 };
});

// Edge profiles: how many strong colour steps sit on each column / row.
function profiles(cell) {
  const ex = new Float64Array(cell.maxX - cell.minX + 2);
  const ey = new Float64Array(cell.maxY - cell.minY + 2);
  for (let y = cell.minY; y <= cell.maxY; y++) for (let x = cell.minX; x <= cell.maxX; x++) {
    const i = at(x, y);
    if (x > cell.minX && dist(i, i - 4) > 60) ex[x - cell.minX]++;
    if (y > cell.minY && dist(i, i - W * 4) > 60) ey[y - cell.minY]++;
  }
  return { ex, ey };
}
for (const cell of cells) Object.assign(cell, profiles(cell));

// Comb score: mean edge strength on the grid lines of period p, best phase.
function comb(e, p) {
  let best = -1, bestPh = 0;
  for (let ph = 0; ph < p; ph += 0.5) {
    let s = 0, n = 0;
    for (let t = ph; t < e.length - 1; t += p) {
      const k = Math.floor(t);
      s += Math.max(e[k], e[k + 1]); n++;
    }
    if (n && s / n > best) { best = s / n; bestPh = ph; }
  }
  return { score: best, phase: bestPh };
}

// Coarse period from autocorrelation of all profiles, then refine.
function autocorr(lag) {
  let s = 0;
  for (const c of cells) for (const e of [c.ex, c.ey]) for (let i = 0; i + lag < e.length; i++) s += e[i] * e[i + lag];
  return s;
}
let coarse = 8, coarseScore = -1;
for (let lag = 8; lag <= 64; lag++) { const s = autocorr(lag); if (s > coarseScore) { coarseScore = s; coarse = lag; } }
let detected = coarse, periodScore = -1;
for (let p = coarse - 1.5; p <= coarse + 1.5; p += 0.02) {
  let s = 0;
  for (const c of cells) s += comb(c.ex, p).score + comb(c.ey, p).score;
  if (s > periodScore) { periodScore = s; detected = p; }
}
const period = Number(opt('grid', 0)) || detected;

// Sample each grid cell's centre: opaque if mostly non-background,
// colour = per-channel median of the non-background pixels.
function sampleFrame(cell, period) {
  const phx = comb(cell.ex, period).phase + cell.minX;
  const phy = comb(cell.ey, period).phase + cell.minY;
  const i0 = Math.floor((cell.minX - phx) / period) - 1, i1 = Math.ceil((cell.maxX - phx) / period) + 1;
  const j0 = Math.floor((cell.minY - phy) / period) - 1, j1 = Math.ceil((cell.maxY - phy) / period) + 1;
  const px = [];
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const xa = Math.round(phx + (i + 0.3) * period), xb = Math.round(phx + (i + 0.7) * period);
    const ya = Math.round(phy + (j + 0.3) * period), yb = Math.round(phy + (j + 0.7) * period);
    const ch = [[], [], []]; let total = 0;
    for (let y = Math.max(0, ya); y <= Math.min(H - 1, yb); y++) for (let x = Math.max(0, xa); x <= Math.min(W - 1, xb); x++) {
      total++;
      const k = at(x, y);
      if (isBg(k)) continue;
      ch[0].push(data[k]); ch[1].push(data[k + 1]); ch[2].push(data[k + 2]);
    }
    if (!total || ch[0].length / total < 0.5) continue;
    const med = ch.map(v => v.sort((a, b) => a - b)[v.length >> 1]);
    // grid indices, plus the source position of this art pixel's left/bottom edges
    px.push({ i, j, sx: phx + i * period, sy: phy + (j + 1) * period, rgb: med });
  }
  return px;
}

// Biggest connected shape only: a ball or a slice of watermelon drawn next
// to the animal is a separate shape and gets dropped.
function keepMain(px) {
  const by = new Map(px.map(p => [`${p.i},${p.j}`, p]));
  const seen = new Set();
  let best = [];
  for (const start of px) {
    const key = `${start.i},${start.j}`;
    if (seen.has(key)) continue;
    const group = [], queue = [start];
    seen.add(key);
    while (queue.length) {
      const p = queue.pop();
      group.push(p);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = `${p.i + dx},${p.j + dy}`;
        if (!by.has(k) || seen.has(k)) continue;
        seen.add(k);
        queue.push(by.get(k));
      }
    }
    if (group.length > best.length) best = group;
  }
  return best;
}

const sample = (cell, p) => (mainOnly ? keepMain(sampleFrame(cell, p)) : sampleFrame(cell, p));
let periods = cells.map(() => period);
let frames = cells.map(c => sample(c, period));
if (even) {
  // Equal area in every frame: the figure should not grow and shrink
  // through the sheet. Area scales with the square of the sampling step.
  const areas = frames.map(f => f.length).slice().sort((a, b) => a - b);
  const target = areas[areas.length >> 1];
  periods = frames.map(f => period * Math.sqrt(f.length / target));
  frames = cells.map((c, i) => sample(c, periods[i]));
  const spread = Math.max(...periods) / Math.min(...periods);
  console.log(`  выровнено по кадрам: разброс размера был ${((spread - 1) * 100).toFixed(0)}%`);
}

// Palette cleanup: merge near-identical colours so noise in the upscale
// does not turn into speckles.
const palette = [];
for (const f of frames) for (const p of f) {
  let m = palette.find(c => Math.abs(c.r - p.rgb[0]) + Math.abs(c.g - p.rgb[1]) + Math.abs(c.b - p.rgb[2]) < 30);
  if (!m) { m = { r: p.rgb[0], g: p.rgb[1], b: p.rgb[2], n: 0, sum: [0, 0, 0] }; palette.push(m); }
  m.n++; m.sum[0] += p.rgb[0]; m.sum[1] += p.rgb[1]; m.sum[2] += p.rgb[2];
  p.pal = m;
}
for (const m of palette) { m.r = Math.round(m.sum[0] / m.n); m.g = Math.round(m.sum[1] / m.n); m.b = Math.round(m.sum[2] / m.n); }

// Frames are lined up - and the ground line is taken - by the animal alone,
// never by whatever flies around her. Otherwise crumbs falling out of the
// watermelon drag the whole capybara sideways instead of flying themselves.
const mains = frames.map(f => (mainOnly ? f : keepMain(f)));
const bounds = mains.map((f, i) => {
  const minY = Math.min(...f.map(p => p.sy));
  const maxY = Math.max(...f.map(p => p.sy));
  // The part that rests on the ground: the bottom quarter of the figure.
  const floorLine = maxY - (maxY - minY) * 0.25;
  const onGround = f.filter(p => p.sy >= floorLine);
  const base = onGround.length ? onGround : f;
  return {
    minX: Math.min(...f.map(p => p.sx)),
    maxX: Math.max(...f.map(p => p.sx)) + periods[i],
    baseMid: (Math.min(...base.map(p => p.sx)) + Math.max(...base.map(p => p.sx)) + periods[i]) / 2,
    minY, maxY,
  };
});
const ground = Math.max(...pick.map(c => bounds[c].maxY));
const ref = cells[pick[0]], refBox = bounds[pick[0]];
const refHeight = refBox.maxY - refBox.minY;
const placed = pick.map(c => {
  const cell = cells[c], box = bounds[c];
  const mid = b => (b.minX + b.maxX) / 2;
  // Hanging frames hang from the top, walking frames stand on their own
  // feet, everything else shares one ground line.
  const baseline = byTop ? box.minY + refHeight : byFeet ? box.maxY : ground;
  let shift = 0; // 'cell': keep the figure where it sits inside its cell
  if (align === 'left') shift = (box.minX - cell.x0) - (refBox.minX - ref.x0);
  if (align === 'right') shift = (box.maxX - cell.x0) - (refBox.maxX - ref.x0);
  if (align === 'centre') shift = (mid(box) - cell.x0) - (mid(refBox) - ref.x0);
  if (align === 'base') shift = (box.baseMid - cell.x0) - (refBox.baseMid - ref.x0);
  return frames[c].map(p => ({
    x: Math.round((p.sx - cell.centre - shift) / periods[c]),
    y: Math.round((p.sy - baseline) / periods[c]) - 1, // -1: row just above the ground line
    pal: p.pal,
  }));
});

// Shrinking a sheet by more than a quarter drops parts of the one-pixel
// outline (it simply falls between the new samples), and the silhouette
// starts to look chewed. Pull the outline back: an edge pixel takes the
// darkest colour that survived next to it. Light details that sit on their
// own - "Zzz", motion lines - have no dark neighbours and stay as they are.
if (period > detected * 1.25) {
  const luma = c => c.r * 0.3 + c.g * 0.6 + c.b * 0.1;
  for (const f of placed) {
    const at = new Map(f.map(p => [`${p.x},${p.y}`, p]));
    const repairs = [];
    for (const p of f) {
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !at.has(`${p.x + dx},${p.y + dy}`));
      if (!open || luma(p.pal) > 200) continue;
      let dark = null;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = at.get(`${p.x + dx},${p.y + dy}`);
        if (n && (!dark || luma(n.pal) < luma(dark))) dark = n.pal;
      }
      if (dark && luma(dark) < 70 && luma(p.pal) > luma(dark) + 30) repairs.push([p, dark]);
    }
    for (const [p, pal] of repairs) p.pal = pal;
  }
  console.log('  силуэт: контур восстановлен после уменьшения');
}

let ext = 0, top = 0;
for (const f of placed) for (const p of f) { ext = Math.max(ext, -p.x, p.x + 1); top = Math.min(top, p.y); }
const fw = 2 * ext, fh = -top;
const out = new PNG({ width: fw * placed.length, height: fh });
placed.forEach((f, k) => {
  for (const p of f) {
    const x = k * fw + ext + p.x, y = fh + p.y;
    if (y < 0 || y >= fh) continue;
    const i = (y * out.width + x) * 4;
    out.data[i] = p.pal.r; out.data[i + 1] = p.pal.g; out.data[i + 2] = p.pal.b; out.data[i + 3] = 255;
  }
});
fs.writeFileSync(outPath, PNG.sync.write(out));
console.log(`${srcPath}\n  grid ${period.toFixed(2)}px (detected ${detected.toFixed(2)}), ${palette.length} colours, ${placed.length} frames of ${fw}x${fh} -> ${outPath} (${out.width}x${out.height})`);
