import { World } from '../src/world/world.js';
import { Pet } from '../src/behavior/pet.js';
import { makeRng } from '../src/behavior/rng.js';

export const BODY = { w: 180, h: 100 };
export const DT = 1 / 60;

const monitor = (x, y, w, h, bar = 'bottom', t = 48) => {
  const work = { x, y, w, h };
  if (bar === 'bottom') work.h -= t;
  if (bar === 'top') { work.y += t; work.h -= t; }
  if (bar === 'left') { work.x += t; work.w -= t; }
  if (bar === 'right') work.w -= t;
  return { x, y, w, h, work };
};

// Hand-picked awkward layouts plus random ones.
export function layouts(count, seed = 7) {
  const out = [
    [monitor(0, 0, 1920, 1080)],
    [monitor(0, 0, 1920, 1080), monitor(1920, 0, 1920, 1080)],
    [monitor(0, 0, 1920, 1080), monitor(1920, 300, 1280, 1024)],            // offset, different height
    [monitor(-1280, -200, 1280, 1024), monitor(0, 0, 2560, 1440, 'left', 300)], // negative coords, wide side bar
    [monitor(0, 0, 1920, 1080), monitor(0, 1080, 1920, 1080)],               // stacked
    [monitor(0, 0, 1080, 1920, 'right'), monitor(1080, 400, 1920, 1080, 'top')], // portrait + top bar
    [monitor(0, 0, 1024, 768), monitor(3000, 900, 800, 600)],                // gap between screens
    [monitor(0, 0, 160, 900)],                                               // screen narrower than the pet
  ];
  const rng = makeRng(seed);
  while (out.length < count) {
    const n = 1 + Math.floor(rng.next() * 3);
    const mons = [];
    let x = Math.round(rng.range(-3000, 0));
    for (let i = 0; i < n; i++) {
      const w = Math.round(rng.range(800, 3000)), h = Math.round(rng.range(600, 2000));
      const y = Math.round(rng.range(-800, 800));
      mons.push(monitor(x, y, w, h, rng.pick(['bottom', 'top', 'left', 'right']), Math.round(rng.range(30, 120))));
      x += w + (rng.chance(0.2) ? Math.round(rng.range(1, 500)) : 0);
    }
    out.push(mons);
  }
  return out;
}

export function union(mons) {
  const x = Math.min(...mons.map(m => m.x)), y = Math.min(...mons.map(m => m.y));
  return { x, y, w: Math.max(...mons.map(m => m.x + m.w)) - x, h: Math.max(...mons.map(m => m.y + m.h)) - y };
}

export function randomWindows(rng, mons, n) {
  const wins = [];
  for (let i = 0; i < n; i++) {
    const m = rng.pick(mons);
    const w = Math.round(rng.range(200, m.w)), h = Math.round(rng.range(150, m.h));
    wins.push({ id: i + 1, x: Math.round(m.x + rng.range(-100, m.w - w + 100)), y: Math.round(m.y + rng.range(-50, m.h - h)), w, h });
  }
  return wins;
}

export function iconGrid(m, rows = 6, cols = 2) {
  const icons = [];
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    icons.push({ x: m.work.x + 14 + c * 76, y: m.work.y + 4 + r * 100, w: 48, h: 48 });
  }
  return icons;
}

// A user who mostly works elsewhere, sometimes drifts the cursor near the
// pet, occasionally flicks it across fast, now and then goes idle.
export function simulatedUser(seed, mons) {
  const rng = makeRng(seed);
  const b = union(mons);
  let x = b.x + b.w / 2, y = b.y + b.h / 2, tx = x, ty = y, speed = 400, idle = 0, until = 0;
  return (t, pet, dt) => {
    if (t >= until) {
      const r = rng.next();
      until = t + rng.range(2, 20);
      if (r < 0.15) { tx = pet.x + rng.range(-300, 300); ty = pet.y - 50; speed = rng.range(40, 200); }
      else if (r < 0.2) { tx = pet.x + rng.range(-80, 80); ty = pet.y - 40; speed = 5000; until = t + 0.5; }
      else if (r < 0.3) { speed = 0; }
      else { tx = b.x + rng.next() * b.w; ty = b.y + rng.next() * b.h; speed = rng.range(300, 2000); }
    }
    const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy), s = Math.min(d, speed * dt);
    const vx = d > 0.5 ? (dx / d) * s / dt : 0, vy = d > 0.5 ? (dy / d) * s / dt : 0;
    if (d > 0.5) { x += (dx / d) * s; y += (dy / d) * s; idle = 0; } else idle += dt;
    return { cursor: { x, y, vx, vy }, idleSec: idle };
  };
}

export function makeScene(mons, { windows = [], icons = [], overlay = union(mons), seed = 1, personality } = {}) {
  const world = new World(BODY);
  world.update({ monitors: mons, overlay, windows, icons });
  const pet = new Pet({ seed, personality, body: BODY });
  pet.spawn(world);
  return { world, pet };
}
