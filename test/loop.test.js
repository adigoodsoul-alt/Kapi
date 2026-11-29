// The simulation does not depend on the frame rate: 60 Hz, 144 Hz and a
// jittery frame clock give the same path over the same model time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedLoop } from '../src/loop.js';
import { layouts, makeScene, randomWindows, iconGrid, simulatedUser, DT } from './helpers.js';
import { makeRng } from '../src/behavior/rng.js';

function run(frameTimes) {
  const mons = layouts(3)[2];
  const rng = makeRng(4);
  const { world, pet } = makeScene(mons, { windows: randomWindows(rng, mons, 4), icons: iconGrid(mons[0]), seed: 4 });
  const user = simulatedUser(4, mons);
  const path = [];
  const loop = new FixedLoop(dt => {
    const t = loop.steps * DT;
    pet.step(dt, { world, hour: 18, ...user(t, pet, dt) });
    path.push(`${pet.x.toFixed(6)},${pet.y.toFixed(6)},${pet.state}`);
  });
  for (const ft of frameTimes) loop.advance(ft);
  return path;
}

const SECONDS = 600;
const frames = (hz) => Array(SECONDS * hz).fill(1 / hz);

test('60 Hz and 144 Hz give the same path', () => {
  const a = run(frames(60)), b = run(frames(144));
  assert.ok(Math.abs(a.length - b.length) <= 1, `${a.length} vs ${b.length} steps`);
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) assert.fail(`paths diverge at step ${i}: ${a[i]} vs ${b[i]}`);
  assert.ok(new Set(a.map(s => s.split(',')[2])).size > 3, 'the pet did something');
});

test('irregular frame times give the same path too', () => {
  const rng = makeRng(99);
  const jitter = [];
  for (let total = 0; total < SECONDS;) { const f = rng.range(0.002, 0.05); jitter.push(f); total += f; }
  const a = run(frames(60)), b = run(jitter);
  const n = Math.min(a.length, b.length);
  assert.ok(n > SECONDS * 60 - 5);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) assert.fail(`paths diverge at step ${i}`);
});
