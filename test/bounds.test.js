// The pet never leaves the screens, whatever the monitor layout, whatever
// the windows do, wherever the user drags and throws her.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, makeScene, randomWindows, iconGrid, simulatedUser, union, DT, BODY } from './helpers.js';
import { makeRng } from '../src/behavior/rng.js';

const inArea = (world, x, y) => world.areas.some(a => x >= a.x - 1 && x <= a.x + a.w + 1 && y >= a.y - 1 && y <= a.y + a.h + 1);
const fitsSomewhere = world => world.areas.some(a => a.w >= BODY.w && a.h >= BODY.h);

test('pet stays inside the screens on any monitor layout', () => {
  const all = layouts(24);
  all.forEach((mons, li) => {
    const rng = makeRng(100 + li);
    // Half of the runs: the overlay got clamped to the first screen only.
    const overlay = li % 2 ? { x: mons[0].x, y: mons[0].y, w: mons[0].w, h: mons[0].h } : union(mons);
    let windows = randomWindows(rng, mons, 5);
    const icons = iconGrid(mons[0]);
    const { world, pet } = makeScene(mons, { windows, icons, overlay, seed: li + 1 });
    const user = simulatedUser(li, mons);
    let grab = null, grabUntil = 0, nextDrag = rng.range(10, 30), nextWin = 3;

    for (let step = 0, t = 0; step < 7200; step++, t += DT) {
      if (t > nextWin) {
        nextWin = t + rng.range(1, 6);
        const r = rng.next();
        if (r < 0.3 && windows.length) windows = windows.filter((_, i) => i !== Math.floor(rng.next() * windows.length));
        else if (r < 0.6) windows = [...randomWindows(rng, mons, 1).map(w => ({ ...w, id: 100 + step })), ...windows];
        else windows = windows.map(w => ({ ...w, x: w.x + Math.round(rng.range(-200, 200)), y: w.y + Math.round(rng.range(-150, 150)) }));
        world.update({ monitors: mons, overlay, windows, icons });
      }
      const input = { world, hour: 10 + (li % 12), ...user(t, pet, DT) };
      if (t > nextDrag && !grab) {
        const b = union(mons);
        grab = { x: pet.x, y: pet.y - 50, tx: b.x + rng.next() * b.w, ty: b.y + rng.next() * b.h };
        grabUntil = t + rng.range(0.3, 1.5);
      }
      if (grab) {
        grab.x += (grab.tx - grab.x) * 0.1; grab.y += (grab.ty - grab.y) * 0.1;
        input.grab = { x: grab.x, y: grab.y };
        if (t > grabUntil) { grab = null; nextDrag = t + rng.range(10, 40); }
      }
      pet.step(DT, input);

      const where = `layout ${li}, t=${t.toFixed(2)}, state ${pet.state}, mode ${pet.mode}, at ${pet.x.toFixed(1)},${pet.y.toFixed(1)}`;
      assert.ok(inArea(world, pet.x, pet.y), 'anchor outside every screen: ' + where);
      if (fitsSomewhere(world)) assert.ok(world.inBounds(pet.x, pet.y, 1.5), 'body sticks out of the screens: ' + where);
    }
  });
});

test('pet follows the real overlay bounds when they shrink', () => {
  const mons = layouts(2)[1];
  const { world, pet } = makeScene(mons, { seed: 3 });
  pet.x = 3000; pet.prevX = 3000;
  pet.step(DT, { world, hour: 12 });
  // Windows clamped the overlay to the first screen: the scene must believe it.
  world.update({ monitors: mons, overlay: { x: 0, y: 0, w: 1920, h: 1080 } });
  for (let i = 0; i < 600; i++) pet.step(DT, { world, hour: 12 });
  assert.ok(pet.x <= 1920 - BODY.w / 2 + 1, `pet at ${pet.x} is outside the overlay`);
  assert.equal(pet.mode, 'ground');
});
