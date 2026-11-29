import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, makeScene, DT, union } from './helpers.js';
import { planClimbRoute, TerrainMemory } from '../src/world/navigation.js';
import { coversMonitor, FullscreenGate } from '../src/sense/fullscreen.js';
import { ACTIONS, climbExpedition, hold } from '../src/behavior/actions.js';

const mons = layouts(1)[0];
const low = { id: 1, x: 500, y: 680, w: 440, h: 220 };
const high = { id: 2, x: 850, y: 150, w: 480, h: 200 };
const update = (world, windows) => world.update({ monitors: mons, overlay: union(mons), windows });
const step = (pet, world, more = {}) => pet.step(DT, { world, hour: 12, ...more });
function scene(windows = [low, high]) {
  const { pet, world } = makeScene(mons, { windows, seed: 8,
    personality: { shyness: 0.3, laziness: 0.3, curiosity: 0.9, playfulness: 0.5 } });
  pet.x = 700;
  pet.standOn(world.floors()[0]);
  pet.needs.energy = 0.95;
  pet.ctx = pet.context({ world, hour: 12 });
  return { pet, world };
}

test('planner finds a two-stage route to an otherwise unreachable high window', () => {
  const { pet, world } = scene();
  assert.ok(!pet.climbOptions().some(t => t.shelf.src === 'win:2'));
  const route = planClimbRoute(world, pet.support, pet.x, new Set(['win:2']));
  assert.deepEqual(route.map(t => t.shelf.src), ['win:1', 'win:2']);
  assert.equal(planClimbRoute(world, pet.support, pet.x, new Set(['win:2']), { maxLegs: 1 }), null);
  assert.equal(planClimbRoute(world, pet.support, pet.x, new Set(['win:2']), { maxNodes: 1 }), null);
  update(world, [high]);
  assert.equal(planClimbRoute(world, world.floors()[0], pet.x, new Set(['win:2'])), null);
});

test('actual exploration chooses and executes a new distant window through a lower shelf', t => {
  const { pet, world } = scene([low]);
  pet.novelty.observe(world.shelves, 0);
  update(world, [low, high]);
  pet.novelty.observe(world.shelves, 1);
  pet.time = 1;
  assert.equal(pet.expedition(), 'win:2');
  const action = ACTIONS.find(a => a.name === 'explore');
  pet.start('explore', action.run(pet), 0, action);
  const landed = new Set();
  for (let i = 0; i < 40 / DT; i++) {
    step(pet, world);
    assert.ok(world.inBounds(pet.x, pet.y));
    if (pet.mode === 'ground') landed.add(pet.support.src);
    if (pet.support?.src === 'win:2') break;
  }
  assert.ok(landed.has('win:1'));
  assert.equal(pet.support?.src, 'win:2');
  t.diagnostic('route: ' + [...landed].join(' -> '));
});

test('route rechecks live geometry after the bridge; missing destination is not followed', () => {
  const { pet, world } = scene();
  pet.start('expedition-test', climbExpedition(pet, 'win:2'), 0);
  for (let i = 0; i < 15 / DT; i++) {
    step(pet, world);
    if (pet.support?.src === 'win:1' && pet.mode === 'ground') break;
  }
  assert.equal(pet.support?.src, 'win:1');
  update(world, [low]);
  for (let i = 0; i < 10 / DT; i++) {
    step(pet, world);
    assert.ok(world.inBounds(pet.x, pet.y));
    assert.notEqual(pet.support?.src, 'win:2');
  }
  assert.notEqual(pet.script?.name, 'expedition-test');
});

test('autonomous Utility AI can select an expedition rather than only executing a forced script', t => {
  let chosen = 0, reached = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { pet, world } = makeScene(mons, { windows: [low], seed,
      personality: { shyness: 0.3, laziness: 0.2, curiosity: 0.95, playfulness: 0.2 } });
    pet.x = 700;
    pet.standOn(world.floors()[0]);
    Object.assign(pet.needs, { energy: 0.95, curiosity: 0.95, boredom: 0.25, social: 0.05 });
    pet.novelty.observe(world.shelves, 0);
    update(world, [low, high]);
    step(pet, world);
    if (pet.script?.name !== 'explore') continue;
    chosen++;
    for (let i = 0; i < 40 / DT; i++) {
      step(pet, world);
      assert.ok(world.inBounds(pet.x, pet.y));
      if (pet.support?.src === 'win:2') { reached++; break; }
      if (pet.script?.name !== 'explore') break;
    }
  }
  t.diagnostic('20 autonomous decisions: exploration=' + chosen + ', destination reached=' + reached);
  assert.ok(chosen >= 10);
  assert.equal(reached, chosen);
});

test('route replans to a moved destination while keeping the same intention', t => {
  const { pet, world } = scene();
  pet.start('expedition-test', climbExpedition(pet, 'win:2'), 0);
  for (let i = 0; i < 15 / DT; i++) {
    step(pet, world);
    if (pet.support?.src === 'win:1' && pet.mode === 'ground') break;
  }
  assert.equal(pet.support?.src, 'win:1');
  // The original target overlapped the right edge of the first window.
  // Move it left, forcing a different live approach point.
  const moved = { ...high, x: 300, y: 170, w: 360 };
  update(world, [low, moved]);
  for (let i = 0; i < 25 / DT; i++) {
    step(pet, world);
    assert.ok(world.inBounds(pet.x, pet.y));
    if (pet.support?.src === 'win:2') break;
    if (pet.script?.name !== 'expedition-test') break;
  }
  assert.equal(pet.support?.src, 'win:2');
  assert.equal(pet.y, moved.y);
  assert.ok(pet.x <= moved.x + moved.w);
  t.diagnostic('replanned arrival: x=' + Math.round(pet.x) + ', y=' + pet.y);
});

test('a removed bridge during ascent falls safely and cancels the route', () => {
  const { pet, world } = scene();
  pet.start('expedition-test', climbExpedition(pet, 'win:2'), 0);
  for (let i = 0; i < 5 / DT && pet.mode !== 'climb'; i++) step(pet, world);
  assert.equal(pet.mode, 'climb');
  update(world, [high]);
  for (let i = 0; i < 5 / DT; i++) {
    step(pet, world);
    assert.ok(world.inBounds(pet.x, pet.y));
  }
  assert.notEqual(pet.script?.name, 'expedition-test');
  assert.equal(pet.mode, 'ground');
  assert.equal(pet.support.kind, 'floor');
});

test('stability is learned only for wide stationary window edges; motion and disappearance reset it', () => {
  const terrain = new TerrainMemory(), body = { w: 180, h: 100 };
  const edge = { kind: 'window', src: 'win:1', x1: 100, x2: 500, y: 200 };
  terrain.observe([edge], 0);
  assert.equal(terrain.safeRest(edge, body, 19), false);
  assert.equal(terrain.safeRest(edge, body, 20), true);
  assert.equal(terrain.safeRest({ ...edge, x2: 150 }, body, 20), false);
  const moved = { ...edge, y: 250 };
  terrain.observe([moved], 21);
  assert.equal(terrain.safeRest(moved, body, 21), false);
  terrain.observe([], 50);
  terrain.observe([moved], 51);
  assert.equal(terrain.safeRest(moved, body, 55), false);
  assert.equal(terrain.safeRest({ kind: 'floor' }, body, 0), true);
  assert.equal(terrain.safeRest({ kind: 'caret', src: 'caret', x1: 0, x2: 1000 }, body, 100), false);
});

test('unsafe support lowers sleep utility and raises retreat utility without prohibiting sleep', () => {
  const { pet, world } = scene([low]);
  const edge = world.shelves.find(s => s.src === 'win:1');
  pet.x = 700;
  pet.y = edge.y;
  pet.standOn(edge);
  pet.needs.energy = 0.2;
  const nap = ACTIONS.find(a => a.name === 'nap');
  const down = ACTIONS.find(a => a.name === 'descend');
  pet.terrain.observe(world.shelves, 0);
  pet.time = 25;
  const stable = [nap.score(pet, pet.ctx), down.score(pet)];
  pet.terrain.observe([{ ...edge, y: edge.y - 5 }], 25);
  assert.ok(nap.score(pet, pet.ctx) < stable[0]);
  assert.ok(down.score(pet) > stable[1]);
  assert.ok(nap.can(pet, pet.ctx));
});

test('fullscreen geometry distinguishes fullscreen, maximized work area and negative-coordinate monitors', () => {
  const m = [{ x: -1920, y: 0, w: 1920, h: 1080 }, ...mons];
  assert.equal(coversMonitor({ x: 0, y: 0, w: 1920, h: 1032 }, m), false);
  assert.equal(coversMonitor({ x: 0, y: 0, w: 1920, h: 1080 }, m), true);
  assert.equal(coversMonitor({ x: -1921, y: -1, w: 1922, h: 1081 }, m), true);
  assert.equal(coversMonitor({ x: -100, y: 0, w: 1800, h: 1080 }, m), false);
  assert.equal(coversMonitor(null, m), false);
  assert.equal(coversMonitor({x:0,y:0,w:Infinity,h:1080}, m), false);
});

test('fullscreen gate hides immediately and requires two clear observations to return', () => {
  const gate = new FullscreenGate();
  assert.equal(gate.sample(false), false);
  assert.equal(gate.sample(true), true);
  assert.equal(gate.sample(false), true);
  assert.equal(gate.sample(true), true);
  assert.equal(gate.sample(false), true);
  assert.equal(gate.sample(false), false);
});

test('quiet mode ignores contact, grab, typing and cursor; autonomous time continues', () => {
  const { pet, world } = scene();
  pet.start('quiet-test', hold(pet, 'sit', 30), 0);
  const trust = pet.brain.trust;
  const cursor = { x: pet.x + 10, y: pet.y - 50, vx: 3000, vy: 0 };
  for (let i = 0; i < 120; i++) step(pet, world, { quiet: true, cursor,
    grab: cursor, poke: true, click: cursor, hovered: true,
    typing: { kind: 'window', area: { x: 100, y: 200, w: 300, h: 400 } } });
  assert.equal(pet.mode, 'ground');
  assert.equal(pet.script.name, 'quiet-test');
  assert.equal(pet.brain.trust, trust);
  assert.ok(pet.time >= 1.99);
  assert.equal(pet.ctx.cursor, null);
  assert.equal(pet.ctx.typing, null);
  step(pet, world, { poke: true });
  assert.equal(pet.script.name, 'poked');
});
