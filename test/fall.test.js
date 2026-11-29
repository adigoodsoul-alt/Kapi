// Every fall ends standing on a shelf or on the bottom of a screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, makeScene, randomWindows, iconGrid, union, DT, BODY } from './helpers.js';
import { makeRng } from '../src/behavior/rng.js';

const MAX_AIR = 10; // seconds; the longest real fall is well under 2

test('falls from anywhere, at any speed, always land', () => {
  layouts(20).forEach((mons, li) => {
    if (!mons.some(m => m.w >= BODY.w && m.h >= BODY.h)) return;
    const rng = makeRng(li + 11);
    const windows = randomWindows(rng, mons, 6);
    const { world, pet } = makeScene(mons, { windows, icons: iconGrid(mons[0]), seed: li });
    const b = union(mons);
    for (let k = 0; k < 150; k++) {
      // Start anywhere in the bounding box, dead zones between screens included.
      pet.x = b.x + rng.next() * b.w;
      pet.y = b.y + rng.next() * b.h;
      pet.startFalling(rng.range(-2000, 2000), rng.range(-2000, 600));
      pet.script = null;
      let t = 0;
      while (pet.mode !== 'ground' && t < MAX_AIR) { pet.step(DT, { world, hour: 12 }); t += DT; }
      assert.equal(pet.mode, 'ground', `layout ${li}, drop ${k}: still in the air after ${MAX_AIR}s at ${pet.x},${pet.y}`);
      assert.ok(world.shelves.includes(pet.support), 'landed on a shelf that does not exist');
      assert.ok(world.inBounds(pet.x, pet.y, 1.5), `layout ${li}, drop ${k}: landed outside the screens`);
    }
  });
});

test('window closing under her feet makes her fall and land', () => {
  const mons = layouts(1)[0];
  const win = { id: 42, x: 400, y: 500, w: 800, h: 400 };
  const { world, pet } = makeScene(mons, { windows: [win], seed: 5 });
  const shelf = world.shelves.find(s => s.src === 'win:42');
  pet.x = 800; pet.y = shelf.y; pet.standOn(shelf);
  pet.step(DT, { world, hour: 12 });
  assert.equal(pet.support.src, 'win:42');

  world.update({ monitors: mons, overlay: null, windows: [] });
  pet.step(DT, { world, hour: 12 });
  assert.equal(pet.state, 'fall');
  let t = 0;
  while (pet.mode !== 'ground' && t < MAX_AIR) { pet.step(DT, { world, hour: 12 }); t += DT; }
  assert.equal(pet.support.kind, 'floor');
  assert.equal(pet.y, 1032);
});

test('she rides a window that moves, and falls when it is covered', () => {
  const mons = layouts(1)[0];
  let win = { id: 7, x: 400, y: 500, w: 800, h: 400 };
  const { world, pet } = makeScene(mons, { windows: [win], seed: 9 });
  const shelf = world.shelves.find(s => s.src === 'win:7');
  pet.x = 800; pet.y = shelf.y; pet.standOn(shelf);
  pet.cooldowns = Object.fromEntries(['wander', 'zoomies', 'explore', 'descend', 'approachCursor'].map(n => [n, 1e9]));

  win = { ...win, x: 500, y: 450 };
  world.update({ monitors: mons, overlay: null, windows: [win] });
  pet.step(DT, { world, hour: 12 });
  assert.equal(pet.y, 450);
  assert.ok(Math.abs(pet.x - 900) < 5, `rode to ${pet.x}`);

  const cover = { id: 8, x: pet.x - 100, y: 300, w: 300, h: 400 };
  world.update({ monitors: mons, overlay: null, windows: [cover, win] });
  pet.step(DT, { world, hour: 12 });
  assert.equal(pet.mode, 'air');
});
