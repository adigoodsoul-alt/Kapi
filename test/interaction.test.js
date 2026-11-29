import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, makeScene, DT } from './helpers.js';
import { hold, ACTIONS } from '../src/behavior/actions.js';
import { Presence } from '../src/behavior/interaction.js';
import { Brain } from '../src/behavior/brain.js';
import { Novelty } from '../src/behavior/novelty.js';

function run(pet, world, seconds, inputs = () => ({})) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    pet.step(DT, { world, hour: 12, ...inputs(i * DT) });
  }
}

function scene(seed = 7) {
  const { pet, world } = makeScene(layouts(1)[0], { seed });
  pet.x = 700;
  pet.standOn(world.floors()[0]);
  pet.start('quiet', hold(pet, 'sit', 120, { look: false }), 0);
  return { pet, world };
}

// Model actual coordinate samples (30 Hz) while simulation runs at 60 Hz.
function strokeInput(pet, { mode = 'stroke', hovered = true, pointerDown = false } = {}) {
  const x = pet.x, y = pet.y - pet.body.h / 2;
  return t => {
    const sample = Math.floor(t * 30 + 1e-8) / 30;
    const phase = sample % 0.8;
    const offset = mode === 'still' ? 0 : mode === 'pass' ? Math.min(42, -42 + sample * 100)
      : mode === 'jitter' ? 2 * Math.sin(sample * 30)
      : -42 + (phase < 0.4 ? phase : 0.8 - phase) * 210;
    return { hovered, pointerDown, cursor: { x: x + offset, y, vx: mode === 'fast' ? 1000 : 210, vy: 0 } };
  };
}

test('gentle reciprocating hover leads to a calm response and trust, with no grab', () => {
  const { pet, world } = scene();
  run(pet, world, 2, strokeInput(pet));
  assert.equal(pet.script.name, 'stroked');
  assert.equal(pet.intentPhase, 'enjoyContact');
  assert.equal(pet.mode, 'ground');
  assert.equal(pet.brain.trust, 0.525);
  run(pet, world, 5, strokeInput(pet));
  assert.equal(pet.brain.trust, 0.525, 'continuous stroking must not farm trust');
});

test('hover, single pass, jitter, fast motion, pressed button and outside motion do not count as stroking', () => {
  for (const opts of [{mode:'still'}, {mode:'pass'}, {mode:'jitter'}, {mode:'fast'},
      {pointerDown:true}, {hovered:false}]) {
    const { pet, world } = scene();
    run(pet, world, 3, strokeInput(pet, opts));
    assert.equal(pet.brain.trust, 0.5, JSON.stringify(opts));
    assert.notEqual(pet.script?.name, 'stroked', JSON.stringify(opts));
  }
});

test('stroking does not wake a sleeping pet; real grab still overrides interaction', () => {
  const { pet, world } = scene();
  pet.asleep = true;
  pet.start('sleeping', hold(pet, 'sleep', 120, { look: false }), 0);
  pet.asleep = true;
  run(pet, world, 2, strokeInput(pet));
  assert.equal(pet.state, 'sleep');
  assert.equal(pet.brain.trust, 0.5);
  pet.start('quiet', hold(pet, 'sit', 120, { look: false }), 0);
  run(pet, world, 2, strokeInput(pet));
  assert.equal(pet.script.name, 'stroked');
  pet.step(DT, { world, hour: 12, grab: { x: pet.x, y: pet.y - 20 } });
  assert.equal(pet.state, 'dragged');
  assert.equal(pet.intentPhase, null);
});

test('presence detects a single return, expires and enforces a cooldown', () => {
  const p = new Presence();
  p.sample(0, 0);
  assert.equal(p.ready(0), false);
  p.sample(300, 10);
  p.sample(0, 11);
  assert.equal(p.ready(11), true);
  p.consume(11);
  p.sample(0, 12);
  assert.equal(p.ready(12), false);
  p.sample(300, 13);
  p.sample(0, 14);
  assert.equal(p.ready(14), false);
  p.sample(400, 400);
  p.sample(0, 401);
  assert.equal(p.ready(401), true);
  assert.equal(p.ready(422), false);
});

test('return after absence triggers one bounded greeting only when interaction is appropriate', t => {
  const { pet, world } = scene();
  const idle = ACTIONS.find(a => a.name === 'idle');
  pet.start('idle', hold(pet, 'sit', 120, { look: false }), 0, idle, 99);
  pet.needs.energy = 0.8;
  const cursor = { x: pet.x + 300, y: pet.y - 40, vx: 0, vy: 0 };
  pet.step(DT, { world, hour: 12, idleSec: 301 });
  pet.step(DT, { world, hour: 12, idleSec: 0.2, cursor });
  assert.equal(pet.script.name, 'greet');
  const phases = new Set([pet.intentPhase]);
  let approachDistance = 0;
  const initialX = pet.x;
  for (let i = 0; i < 15 / DT; i++) {
    pet.step(DT, { world, hour: 12, idleSec: 0.2, cursor });
    if (pet.script.name === 'greet') {
      phases.add(pet.intentPhase);
      approachDistance = Math.max(approachDistance, pet.x - initialX);
    }
  }
  assert.deepEqual([...phases], ['noticeReturn','approach','companionship']);
  assert.ok(approachDistance > 100 && approachDistance < 230);
  assert.notEqual(pet.script?.name, 'greet');
  assert.equal(pet.brain.trust, 0.5);
  t.diagnostic('greeting: ' + [...phases].join(' -> '));
});

test('greeting never interrupts sleep, committed activity or typing', () => {
  for (const mode of ['sleep', 'committed', 'typing']) {
    const { pet, world } = scene();
    const idle = ACTIONS.find(a => a.name === 'idle');
    pet.start(mode, hold(pet, mode === 'sleep' ? 'sleep' : 'sit', 120), 0,
      mode === 'typing' ? idle : null, 99);
    pet.asleep = mode === 'sleep';
    const cursor = { x: pet.x + 200, y: pet.y - 40, vx: 0, vy: 0 };
    pet.step(DT, { world, hour: 12, idleSec: 301 });
    run(pet, world, 2, () => ({ idleSec: 0.2, cursor,
      typing: mode === 'typing' ? {kind:'window', area:{x:200,y:200,w:500,h:300}} : null }));
    assert.notEqual(pet.script?.name, 'greet', mode);
  }
});

test('rest intention connects arrival, settling, grooming, sleep and waking', t => {
  const { pet, world } = scene();
  pet.brain = new Brain({version:1, trust:0.5, rest:[0,0,120]});
  pet.x = pet.support.x2 - 650;
  pet.needs.energy = 0.25;
  const action = ACTIONS.find(a => a.name === 'returnToRest');
  assert.ok(action.can(pet));
  pet.start(action.name, action.run(pet), 0, action);
  const phases = new Set(), states = new Set();
  for (let i = 0; i < 100 / DT; i++) {
    pet.step(DT, { world, hour: 12 });
    if (pet.script?.name !== action.name) break;
    phases.add(pet.intentPhase);
    states.add(pet.state);
  }
  assert.deepEqual([...phases], ['findRest','settle','groom','nap']);
  for (const s of ['walk','sit','groom','sleep','wake']) assert.ok(states.has(s), s);
  assert.notEqual(pet.script?.name, action.name);
  t.diagnostic('rest: ' + [...states].join(' -> '));
});

test('physical interruption cancels the rest intention without resuming stale phases', () => {
  const { pet, world } = scene();
  pet.brain = new Brain({version:1, trust:0.5, rest:[0,0,120]});
  pet.needs.energy = 0.25;
  const action = ACTIONS.find(a => a.name === 'returnToRest');
  pet.start(action.name, action.run(pet), 0, action);
  run(pet, world, 1);
  assert.equal(pet.intentPhase, 'findRest');
  pet.step(DT, { world, hour: 12, grab: {x:pet.x,y:pet.y - 20} });
  assert.equal(pet.script.name, 'dragged');
  assert.equal(pet.intentPhase, null);
  assert.ok(pet.cooldowns.returnToRest > pet.time);
});

test('new window interest expires, is consumed by visiting, and is not reset by movement or occlusion', () => {
  const n = new Novelty();
  const edge = (src, x1 = 0) => ({ kind: 'window', src, x1 });
  n.observe([edge('a')], 0);
  assert.equal(n.interest('a', 0), 0);
  n.observe([edge('a', 20), edge('b')], 1);
  assert.equal(n.interest('b', 1), 1);
  n.observe([edge('a'), edge('b', 100)], 20);
  assert.ok(n.interest('b', 20) < 1);
  assert.equal(n.interest('b', 91), 0);
  n.observe([edge('a')], 25);
  n.observe([edge('a'), edge('b')], 26);
  assert.equal(n.interest('b', 26), 0);
  n.observe([edge('a'), edge('b'), edge('c')], 27);
  n.visit('c');
  assert.equal(n.interest('c', 27), 0);
  n.observe([edge('a'), edge('b'), edge('c', 80)], 28);
  assert.equal(n.interest('c', 28), 0);
});

test('a newly visible reachable window increases actual exploration preference', t => {
  let novelSelections = 0, controlSelections = 0;
  const mons = layouts(1)[0];
  const old = { id: 1, x: 250, y: 680, w: 300, h: 220 };
  const fresh = { id: 2, x: 900, y: 680, w: 300, h: 220 };
  for (let seed = 1; seed <= 120; seed++) {
    const choose = novel => {
      const { pet, world } = makeScene(mons, { windows: novel ? [old] : [old, fresh], seed });
      pet.x = 725;
      pet.standOn(world.floors()[0]);
      pet.persona = { ...pet.persona, curiosity: 0.8 };
      pet.novelty.observe(world.shelves, 0);
      world.update({ monitors: mons, overlay: null, windows: [old, fresh] });
      pet.novelty.observe(world.shelves, 1);
      pet.time = 1;
      pet.ctx = pet.context({ world, hour: 12 });
      const chosen = pet.pickClimb();
      assert.ok(chosen);
      return chosen.shelf.src === 'win:2';
    };
    if (choose(false)) controlSelections++;
    if (choose(true)) novelSelections++;
  }
  t.diagnostic('120 paired seeds: ordinary=' + controlSelections + ', novel=' + novelSelections);
  assert.ok(novelSelections > controlSelections + 15);
});
