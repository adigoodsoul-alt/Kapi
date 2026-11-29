// Reproducible pixel-art derivatives of the original sheets. No resampling
// other than whole-pixel rows; the feet and the palette stay unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'sprites');
const read = (name, count, i) => {
  const src = PNG.sync.read(fs.readFileSync(path.join(dir, name + '.png')));
  const frame = new PNG({ width: src.width / count, height: src.height });
  PNG.bitblt(src, frame, i * frame.width, 0, frame.width, frame.height, 0, 0);
  return frame;
};
const copy = p => {
  const out = new PNG({ width: p.width, height: p.height });
  p.data.copy(out.data);
  return out;
};
function paint(p, x, y, hex) {
  const i = (y * p.width + x) * 4;
  const rgb = Buffer.from(hex, 'hex');
  rgb.copy(p.data, i);
  p.data[i + 3] = 255;
}
function eye(p, x, y, fur, dark) {
  const out = copy(p);
  for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 2; dx++) {
    paint(out, x + dx, y + dy, fur);
  }
  paint(out, x - 1, y + 1, dark);
  paint(out, x, y + 2, dark);
  paint(out, x + 1, y + 2, dark);
  return out;
}
// Move just the upper silhouette down by one or two pixels, keeping the
// lower body unchanged. Integer sampling keeps the original hard edges.
function nod(p, amount, pivot) {
  if (!amount) return copy(p);
  const out = copy(p), stride = p.width * 4;
  out.data.fill(0, 0, pivot * stride);
  for (let y = amount; y < pivot; y++) {
    const sy = Math.min(pivot - 1, Math.floor((y - amount) * pivot / (pivot - amount)));
    p.data.copy(out.data, y * stride, sy * stride, (sy + 1) * stride);
  }
  return out;
}
function sheet(name, frames) {
  const { width, height } = frames[0];
  const out = new PNG({ width: width * frames.length, height });
  frames.forEach((f, i) => {
    if (f.width !== width || f.height !== height) throw Error('frame size mismatch: ' + name);
    PNG.bitblt(f, out, 0, 0, width, height, i * width, 0);
  });
  fs.writeFileSync(path.join(dir, name + '.png'), PNG.sync.write(out));
  console.log(name + ': ' + frames.length + ' x ' + width + 'x' + height);
}

const sit = read('sit', 4, 3);
const pleased = eye(sit, 28, 4, 'd48854', '25140c');
sheet('affection', [sit, pleased, nod(pleased, 1, 13), nod(pleased, 2, 13),
  nod(pleased, 1, 13), pleased]);

const idle = read('idle_calm', 4, 0);
const blink = eye(idle, 32, 5, 'cf8855', '281c19');
const bright = copy(idle);
paint(bright, 32, 6, '726d69');
paint(bright, 33, 6, '281c19');
sheet('alert', [nod(idle, 1, 17), idle, bright, blink, idle]);
sheet('drowsy', [sit, nod(pleased, 1, 13), nod(pleased, 2, 13), nod(pleased, 2, 13)]);

const scared = read('scared', 1, 0);
sheet('scared_motion', [scared, nod(scared, 1, 15), nod(scared, 2, 15), scared]);

const wake = read('wake', 1, 0);
const sleepy = eye(wake, 20, 5, 'c37e4c', '41210d');
sheet('wake_motion', [nod(sleepy, 2, 18), nod(sleepy, 1, 18), wake, copy(wake)]);

// Original standing silhouette, four independently phased feet. The body
// and muzzle stay pixel-identical; only the lowest four rows are redrawn.
function walkPose(hind, front, liftHind, liftFront) {
  const out = copy(idle), w = idle.width, stride = w * 4;
  out.data.fill(0, 22 * stride);
  const leg = (left, right, shift, lift, far) => {
    for (let y = 22; y < idle.height; y++) {
      for (let x = left; x <= right; x++) {
        const i = (y * w + x) * 4;
        if (!idle.data[i + 3]) continue;
        const dx = x + Math.round(shift * (y - 21) / 4);
        const dy = y - (lift && y > 22 ? 1 : 0);
        if (far) paint(out, dx, dy, '925b38');
        else idle.data.copy(out.data, (dy * w + dx) * 4, i, i + 4);
      }
    }
  };
  leg(7, 17, -hind + 2, !liftHind, true);
  leg(22, 34, -front + 2, !liftFront, true);
  leg(7, 17, hind, liftHind, false);
  leg(22, 34, front, liftFront, false);
  return out;
}
sheet('walk_motion', [
  walkPose(-3, 3, false, false), walkPose(-1, 1, false, true),
  walkPose(1, -1, false, true), walkPose(3, -3, false, false),
  walkPose(1, -1, true, false), walkPose(-1, 1, true, false),
]);
