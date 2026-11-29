// Behaviour does not get stuck: over a simulated hour she goes through at
// least six different states and none takes more than half of the time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, makeScene, randomWindows, iconGrid, simulatedUser, DT } from './helpers.js';
import { makeRng } from '../src/behavior/rng.js';
import { rollPersonality } from '../src/behavior/personality.js';
import { jumpTo } from '../src/behavior/actions.js';

function simulateHour(hour, seed) {
  const mons = layouts(1)[0];
  const rng = makeRng(seed);
  const personality = rollPersonality(rng.next);
  const { world, pet } = makeScene(mons, {
    windows: randomWindows(rng, mons, 3), icons: iconGrid(mons[0]), seed, personality,
  });
  const user = simulatedUser(seed, mons);
  const time = {}, actions = {};
  let longest = 0, same = 0, last = null;
  for (let t = 0; t < 3600; t += DT) {
    pet.step(DT, { world, hour: hour + t / 3600, ...user(t, pet, DT) });
    time[pet.state] = (time[pet.state] || 0) + DT;
    if (pet.script?.action) actions[pet.script.name] = (actions[pet.script.name] || 0) + DT;
    same = pet.state === last ? same + DT : 0;
    last = pet.state;
    longest = Math.max(longest, same);
  }
  return { time, actions, longest, personality };
}

for (const hour of [7, 10, 13, 16, 19]) {
  test(`an hour starting at ${hour}:00 is varied`, t => {
    for (const seed of [1, 2, 3]) {
      const { time, actions, longest, personality } = simulateHour(hour, seed * 31 + hour);
      const shares = Object.entries(time).map(([s, v]) => [s, v / 3600]).sort((a, b) => b[1] - a[1]);
      t.diagnostic(`seed ${seed} ${JSON.stringify(personality)}\n  states: ${shares.map(([s, v]) => `${s} ${(v * 100).toFixed(0)}%`).join(', ')}` +
        `\n  actions: ${Object.entries(actions).sort((a, b) => b[1] - a[1]).map(([a, v]) => `${a} ${(v / 36).toFixed(0)}%`).join(', ')}` +
        `\n  longest single state: ${longest.toFixed(0)}s`);
      assert.ok(shares.length >= 6, `only ${shares.length} states: ${shares.map(s => s[0])}`);
      assert.ok(shares[0][1] <= 0.5, `${shares[0][0]} took ${(shares[0][1] * 100).toFixed(0)}% of the hour`);
    }
  });
}

test('she climbs onto icons and window edges, and comes back down', () => {
  const mons = layouts(1)[0];
  const windows = [{ id: 1, x: 300, y: 520, w: 900, h: 400 }, { id: 2, x: 1250, y: 300, w: 500, h: 600 }];
  const { world, pet } = makeScene(mons, { windows, icons: iconGrid(mons[0], 6, 3), seed: 12 });
  const visited = new Set();
  let onFloor = 0, off = 0;
  for (let t = 0; t < 3600; t += DT) {
    pet.step(DT, { world, hour: 11 });
    if (pet.mode === 'ground') {
      visited.add(pet.support.kind);
      if (pet.support.kind === 'floor') onFloor += DT; else off += DT;
    }
  }
  assert.ok(visited.has('icon'), `never stood on an icon (visited: ${[...visited]})`);
  assert.ok(visited.has('window'), `never stood on a window edge (visited: ${[...visited]})`);
  assert.ok(off > 60, `only ${off.toFixed(0)}s spent up on shelves`);
  assert.ok(onFloor > 600, `only ${onFloor.toFixed(0)}s spent on the floor — she never comes down`);
});

test('a jump lands her on the shelf she aimed at', () => {
  const mons = layouts(1)[0];
  const ledge = { id: 1, x: 700, y: 880, w: 400, h: 152 };
  const { world, pet } = makeScene(mons, { windows: [ledge], seed: 2 });
  const floor = world.floors()[0];
  pet.x = 560; pet.y = floor.y; pet.standOn(floor);
  pet.step(DT, { world, hour: 12 });

  const target = pet.jumpTargets().find(t => t.shelf.src === 'win:1');
  assert.ok(target, 'the ledge is not considered jumpable');
  pet.start('jump', jumpTo(pet, target), 0);

  let airborne = 0, top = pet.y, landed = false;
  for (let t = 0; t < 5 && !landed; t += DT) {
    pet.step(DT, { world, hour: 12 });
    if (pet.mode === 'air') { airborne += DT; top = Math.min(top, pet.y); }
    else if (airborne > 0) landed = true;
  }
  assert.equal(pet.support.src, 'win:1', `landed on ${pet.support.src} instead of the ledge`);
  assert.ok(airborne > 0.3, `the flight took only ${airborne.toFixed(2)}s`);
  assert.ok(floor.y - top > 200, `she only rose ${(floor.y - top).toFixed(0)}px`);
});

test('she climbs onto the line that is being typed on', () => {
  const mons = layouts(1)[0];
  const { world, pet } = makeScene(mons, { seed: 21 });
  const caret = { kind: 'caret', x: 900, y: 600, h: 20, area: { x: 400, y: 200, w: 1000, h: 600 } };
  world.update({ monitors: mons, overlay: null, caret });
  assert.ok(world.shelves.some(s => s.kind === 'caret'), 'the line of text is not a shelf');

  let onLine = 0, nearCaret = 0;
  for (let t = 0; t < 180; t += DT) {
    pet.step(DT, { world, hour: 12, idleSec: 0.2, typing: caret });
    if (pet.support && pet.support.kind === 'caret') {
      onLine += DT;
      if (Math.abs(pet.x - caret.x) < 220) nearCaret += DT;
    }
  }
  assert.ok(onLine > 5, `only ${onLine.toFixed(1)}s spent on the line of text`);
  assert.ok(nearCaret > onLine * 0.5, `she stayed away from the caret: ${nearCaret.toFixed(1)}s of ${onLine.toFixed(1)}s`);
});

test('when the caret is gone she does not hang in the air', () => {
  const mons = layouts(1)[0];
  const caret = { kind: 'caret', x: 900, y: 600, h: 20, area: { x: 400, y: 200, w: 1000, h: 600 } };
  const { world, pet } = makeScene(mons, { seed: 4 });
  world.update({ monitors: mons, overlay: null, caret });
  const line = world.shelves.find(s => s.kind === 'caret');
  pet.x = 900; pet.y = line.y; pet.standOn(line);
  pet.step(DT, { world, hour: 12, typing: caret });
  assert.equal(pet.support.kind, 'caret');

  world.update({ monitors: mons, overlay: null }); // focus left the text field
  pet.step(DT, { world, hour: 12 });
  assert.equal(pet.state, 'fall');
  let t = 0;
  while (pet.mode !== 'ground' && t < 10) { pet.step(DT, { world, hour: 12 }); t += DT; }
  assert.equal(pet.support.kind, 'floor');
});

test('changing her mind mid-climb does not leave her hanging', () => {
  const mons = layouts(1)[0];
  const caret = { kind: 'caret', x: 900, y: 600, h: 20, area: { x: 400, y: 200, w: 1000, h: 600 } };
  const { world, pet } = makeScene(mons, { seed: 7 });
  world.update({ monitors: mons, overlay: null, caret });
  const input = { world, hour: 12, idleSec: 0.2, typing: caret };

  let climbed = false;
  for (let t = 0; t < 120 && !climbed; t += DT) {
    pet.step(DT, input);
    if (pet.mode === 'climb') climbed = true;
  }
  assert.ok(climbed, 'she never started climbing');

  // Something more attractive turns up while she is halfway up the wall.
  pet.needs.boredom = 1;
  pet.needs.social = 1;
  pet.nextReconsider = 0;
  for (let i = 0; i < 4; i++) pet.step(DT, input);

  let stuck = 0;
  for (let t = 0; t < 20; t += DT) {
    pet.step(DT, input);
    stuck = pet.mode === 'ground' ? 0 : stuck + DT;
    assert.ok(stuck < 12, `stuck off the ground for ${stuck.toFixed(1)}s in mode ${pet.mode}, script ${pet.script?.name}`);
  }
});

test('she never freezes: off the ground only in short bursts', () => {
  const mons = layouts(1)[0];
  const rng = makeRng(3);
  const caret = { kind: 'caret', x: 1200, y: 500, h: 20, area: { x: 300, y: 100, w: 1300, h: 800 } };
  const { world, pet } = makeScene(mons, {
    windows: randomWindows(rng, mons, 3), icons: iconGrid(mons[0]), seed: 3,
  });
  world.update({ monitors: mons, overlay: null, windows: randomWindows(rng, mons, 3), icons: iconGrid(mons[0]), caret });
  const user = simulatedUser(3, mons);

  let off = 0, worstOff = 0, still = 0, worstStill = 0, last = '';
  const resting = new Set(['idle', 'sit', 'sleep', 'eat', 'groom', 'wake', 'land', 'play', 'dragged', 'scared']);
  for (let t = 0; t < 1800; t += DT) {
    pet.step(DT, { world, hour: 12, typing: caret, ...user(t, pet, DT) });
    off = pet.mode === 'ground' ? 0 : off + DT;
    worstOff = Math.max(worstOff, off);
    const key = `${Math.round(pet.x)},${Math.round(pet.y)},${pet.state}`;
    still = key === last && !resting.has(pet.state) ? still + DT : 0;
    last = key;
    worstStill = Math.max(worstStill, still);
  }
  assert.ok(worstOff < 12, `she spent ${worstOff.toFixed(1)}s in a row off the ground`);
  assert.ok(worstStill < 3, `she stood still in a moving state for ${worstStill.toFixed(1)}s`);
});

test('she can be picked up off the ground, cursor on her is not a fright', () => {
  const mons = layouts(1)[0];
  const { world, pet } = makeScene(mons, { seed: 15 });
  let walking = false;
  // The interaction test must allow a legitimate midday nap to finish.
  for (let t = 0; t < 180 && !walking; t += DT) {
    pet.step(DT, { world, hour: 12 });
    walking = pet.state === 'walk';
  }
  assert.ok(walking, 'she never started walking');

  // The hand reaching for her moves fast, but it is on her, not at her.
  const hand = () => ({ x: pet.x, y: pet.y - 20, vx: 6000, vy: 0 });
  for (let t = 0; t < 0.5; t += DT) pet.step(DT, { world, hour: 12, hovered: true, cursor: hand() });
  assert.notEqual(pet.script.name, 'scared', 'she bolted from the hand about to grab her');

  // Grab, lift, carry, drop.
  const grab = { x: pet.x, y: pet.y - 20 };
  pet.step(DT, { world, hour: 12, hovered: true, grab });
  assert.equal(pet.state, 'dragged');
  for (let t = 0; t < 1; t += DT) pet.step(DT, { world, hour: 12, grab: { x: 700, y: 400 } });
  assert.ok(pet.y < 600, `she was not lifted (y=${pet.y.toFixed(0)})`);

  let t = 0;
  while (pet.mode !== 'ground' && t < 6) { pet.step(DT, { world, hour: 12 }); t += DT; }
  assert.equal(pet.support.kind, 'floor', 'she never landed after being dropped');
});

test('personality changes behaviour', () => {
  const lazy = { shyness: 0.5, laziness: 0.85, curiosity: 0.2, playfulness: 0.15, seed: 5 };
  const lively = { shyness: 0.5, laziness: 0.15, curiosity: 0.85, playfulness: 0.85, seed: 5 };
  const run = personality => {
    const mons = layouts(1)[0];
    const { world, pet } = makeScene(mons, { icons: iconGrid(mons[0]), personality, seed: 5 });
    let path = 0, resting = 0;
    for (let t = 0; t < 1800; t += DT) {
      const x = pet.x, y = pet.y;
      pet.step(DT, { world, hour: 18 });
      path += Math.abs(pet.x - x) + Math.abs(pet.y - y);
      if (['sit', 'sleep', 'idle'].includes(pet.state)) resting += DT;
    }
    return { path, resting };
  };
  const a = run(lazy), b = run(lively);
  assert.ok(b.path > a.path * 1.3, `lively covered ${b.path.toFixed(0)}px vs lazy ${a.path.toFixed(0)}px`);
  assert.ok(a.resting > b.resting, `lazy rested ${a.resting.toFixed(0)}s vs lively ${b.resting.toFixed(0)}s`);
});

test('long system idle at night puts her to sleep, and she washes after waking', () => {
  const mons = layouts(1)[0];
  const { world, pet } = makeScene(mons, { seed: 8 });
  const after = [];
  let idle = 0;
  for (let t = 0; t < 1500; t += DT) {
    idle = t < 1400 ? idle + DT : 0; // user comes back at t=1400
    pet.step(DT, { world, hour: 2, idleSec: idle });
    if (t > 1300 && t < 1400) assert.equal(pet.state, 'sleep', `at night with idle ${idle.toFixed(0)}s she is ${pet.state}`);
    if (t >= 1400 && after[after.length - 1] !== pet.state) after.push(pet.state);
  }
  assert.deepEqual(after.slice(0, 2), ['wake', 'groom']);
});

test('a fast cursor next to her scares her, a slow one does not', () => {
  const mons = layouts(1)[0];
  const personality = { shyness: 0.6, laziness: 0.5, curiosity: 0.5, playfulness: 0.5, seed: 3 };
  const { world, pet } = makeScene(mons, { personality, seed: 3 });
  const near = (speed) => ({ x: pet.x + 60, y: pet.y - 50, vx: speed, vy: 0 });
  for (let i = 0; i < 120; i++) pet.step(DT, { world, hour: 12, cursor: near(100) });
  assert.notEqual(pet.script.name, 'scared');
  pet.step(DT, { world, hour: 12, cursor: near(6000) });
  assert.equal(pet.script.name, 'scared');
});
