import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Brain, normalizeMemory } from '../src/behavior/brain.js';
import { MemoryStore } from '../src/behavior/memory-store.js';
import { ACTIONS, hold, pester } from '../src/behavior/actions.js';
import { layouts, makeScene, DT } from './helpers.js';

const profile = (trust = 0.5, rest = [0, 0, 0]) => ({ version: 1, trust, rest });
const profile2 = (trust = 0.5, rest = [0, 0, 0]) => ({ version: 2, trust, rest,
  habits:{bins:Array.from({length:6},()=>({total:0,active:0})),rewards:{}} });
const step = (pet, world, seconds, input = {}) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) pet.step(DT, { world, hour: 12, ...input });
};

test('intentional pats build lasting trust, repeated clicks cannot farm it, rough handling lowers it', () => {
  const { pet, world } = makeScene(layouts(1)[0], { seed: 3 });
  pet.step(DT, { world, hour: 12, poke: true });
  assert.equal(pet.brain.trust, 0.525);
  step(pet, world, 1, { poke: true });
  assert.equal(pet.brain.trust, 0.525);
  // Model a rough release, separately from the transient startle response.
  pet.brain.contact('rough');
  assert.ok(pet.brain.trust < 0.5);
  assert.ok(pet.brain.stress >= 0.35);
  const saved = pet.brain.snapshot();
  const reopened = new Brain(saved);
  assert.equal(reopened.trust, saved.trust);
  assert.equal(reopened.stress, 0);
});

test('same cursor and character, different learned trust: different actual reactions', t => {
  const personality = { shyness: 0.5, laziness: 0.5, curiosity: 0.5, playfulness: 0.5, seed: 4 };
  const react = trust => {
    const { pet, world } = makeScene(layouts(1)[0], { personality, seed: 4 });
    pet.brain = new Brain(profile(trust));
    pet.step(DT, { world, hour: 12, cursor: { x: pet.x + 60, y: pet.y - 50, vx: 2100, vy: 0 } });
    return pet.state;
  };
  const cautious = react(0.1), familiar = react(0.9);
  t.diagnostic(`identical 2100 px/s cursor: low trust=${cautious}, high trust=${familiar}`);
  assert.equal(cautious, 'scared');
  assert.notEqual(familiar, 'scared');
});

test('real simulated drag release distinguishes a gentle carry from a rough throw', () => {
  const release = rough => {
    const { pet, world } = makeScene(layouts(1)[0], { seed: 3 });
    const grab = { x: pet.x, y: pet.y - 20 };
    pet.step(DT, { world, hour: 12, grab });
    assert.equal(pet.state, 'dragged');
    if (rough) pet.step(DT, { world, hour: 12, grab: { x: grab.x + 100, y: grab.y } });
    else step(pet, world, 1, { grab });
    pet.step(DT, { world, hour: 12 });
    return pet.brain;
  };
  assert.ok(release(false).trust > 0.5);
  const rough = release(true);
  assert.ok(rough.trust < 0.5);
  assert.ok(rough.stress > 0.3);
});

test('trust grows with diminishing returns instead of instantly maxing out', () => {
  const brain = new Brain(profile());
  for (let i = 0; i < 20; i++) {
    brain.clock = i * 10;
    brain.contact('pat');
  }
  assert.ok(brain.trust > 0.75 && brain.trust < 0.9);
});

test('ordinary absence does not reduce trust; stress subsides and hunger responds to eating', () => {
  const { pet, world } = makeScene(layouts(1)[0], { seed: 2 });
  pet.brain.startled();
  pet.start('rest-test', hold(pet, 'sit', 40, { look: false }), 0);
  const hunger = pet.brain.hunger;
  step(pet, world, 30, { idleSec: 100 });
  assert.equal(pet.brain.trust, 0.5);
  assert.ok(pet.brain.stress < 0.02);
  assert.ok(pet.brain.hunger > hunger);
  pet.brain.hunger = 0.8;
  pet.start('meal-test', hold(pet, 'eat', 8, { look: false }), 0);
  step(pet, world, 6);
  assert.ok(pet.brain.hunger < 0.3);
  assert.ok(pet.brain.joy > 0.5);
});

test('learns a rest zone and returns to it using current floor geometry', () => {
  const { pet, world } = makeScene(layouts(1)[0], { seed: 4 });
  const floor = world.floors()[0];
  pet.x = floor.x1 + (floor.x2 - floor.x1) * 0.85;
  pet.standOn(floor);
  pet.start('rest-test', hold(pet, 'sit', 60, { look: false }), 0);
  step(pet, world, 45);
  assert.ok(pet.brain.memory.rest[2] >= 30);
  const saved = pet.brain.snapshot();
  pet.brain = new Brain(saved);
  const target = pet.brain.favorite(floor);
  assert.ok(target > floor.x1 + (floor.x2 - floor.x1) * 0.66);
  pet.x = floor.x1 + 20;
  pet.needs.energy = 0.45;
  const action = ACTIONS.find(a => a.name === 'returnToRest');
  assert.ok(action.can(pet));
  pet.start(action.name, action.run(pet), 0);
  for (let i = 0; i < 30 / DT; i++) {
    pet.step(DT, { world, hour: 12 });
    if (pet.state === 'sit' && Math.abs(pet.x - target) < 2) break;
  }
  assert.ok(Math.abs(pet.x - target) < 2);
  assert.equal(pet.state, 'sit');
  assert.equal(pet.brain.favorite({ kind: 'window', x1: 0, x2: 1000 }), null);
});

test('learned rest preferences and hunger participate in actual autonomous decisions', t => {
  let hungryMeals = 0, satiatedMeals = 0, favoriteReturns = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const decide = (hunger, learned) => {
      const { pet, world } = makeScene(layouts(1)[0], { seed });
      pet.x = pet.support.x1 + 20;
      Object.assign(pet.needs, { energy: learned ? 0.49 : 0.8, boredom: 0.05, curiosity: 0.1, social: 0.1 });
      pet.brain = new Brain(learned ? profile(0.5, [0, 0, 120]) : profile());
      pet.brain.hunger = hunger;
      pet.brain.stress = learned ? 0.65 : 0;
      pet.step(DT, { world, hour: 12 });
      return pet.script?.name;
    };
    if (decide(0.95, false) === 'eat') hungryMeals++;
    if (decide(0.05, false) === 'eat') satiatedMeals++;
    if (decide(0.25, true) === 'returnToRest') favoriteReturns++;
  }
  t.diagnostic(`40 seeds: hungry meals=${hungryMeals}, satiated meals=${satiatedMeals}, learned rest returns=${favoriteReturns}`);
  assert.ok(hungryMeals >= 20);
  assert.equal(satiatedMeals, 0);
  assert.ok(favoriteReturns >= 15);
});

test('attention debt grows only during pestering and recovers during independence', () => {
  const { pet, world } = makeScene(layouts(1)[0], { seed: 7 });
  const typing = { kind: 'window', area: { x: 400, y: 200, w: 600, h: 300 } };
  const before = pet.brain.bias('pester');
  pet.start('pester', pester(pet), 0);
  step(pet, world, 20, { typing });
  assert.ok(pet.brain.attentionDebt > 0.65);
  assert.ok(pet.brain.bias('pester') < before - 0.4);
  pet.start('independent', hold(pet, 'sit', 90, { look: false }), 0);
  step(pet, world, 85);
  assert.equal(pet.brain.attentionDebt, 0);
});

test('during continuous typing she also lives independently', t => {
  for (const seed of [21, 33, 75]) {
    const mons = layouts(1)[0];
    const { pet, world } = makeScene(mons, { seed });
    const caret = { kind: 'caret', x: 900, y: 600, h: 20, area: { x: 400, y: 200, w: 1000, h: 600 } };
    world.update({ monitors: mons, overlay: null, caret });
    const actions = new Set();
    let pesterSteps = 0;
    for (let i = 0; i < 900 / DT; i++) {
      pet.step(DT, { world, hour: 12, idleSec: 0.2, typing: caret });
      if (pet.script?.name === 'pester') pesterSteps++;
      else if (pet.script?.action) actions.add(pet.script.name);
    }
    const share = pesterSteps * DT / 900;
    t.diagnostic(`seed ${seed}: attention ${(share * 100).toFixed(1)}%, other actions ${actions.size}`);
    assert.ok(share > 0.03 && share < 0.5);
    assert.ok(actions.size >= 5);
  }
});

test('caret outside a reachable shelf does not produce walking in place', () => {
  const { pet, world } = makeScene(layouts(1)[0], { seed: 8 });
  pet.x = pet.support.x2;
  pet.setState('walk');
  const typing = { kind: 'window', area: { x: pet.x + 500, y: 0, w: 100, h: 100 } };
  pet.start('pester', pester(pet), 0);
  step(pet, world, 2, { typing });
  assert.equal(pet.state, 'idle');
});

test('memory stores bounded aggregates only, preserves corrupt and future-version files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-brain-'));
  try {
    const file = path.join(dir, 'brain-memory.json');
    const store = new MemoryStore(file, () => {});
    assert.deepEqual(store.load(), profile2());
    assert.equal(store.save({ ...profile2(0.8, [50, 0, 9000]), coordinates: [22, 33], text: 'not saved' }), true);
    assert.deepEqual(new MemoryStore(file).load(), profile2(0.8, [50, 0, 3600]));
    assert.equal(store.save(profile2(0.7, [1, 2, 3])), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), profile2(0.7, [1, 2, 3]));
    for (const raw of ['{broken', '{"version":99,"future":true}']) {
      fs.writeFileSync(file, raw);
      const readonly = new MemoryStore(file, () => {});
      assert.deepEqual(readonly.load(), profile2());
      assert.equal(readonly.save(profile2(0.9)), false);
      assert.equal(fs.readFileSync(file, 'utf8'), raw);
    }
    assert.deepEqual(normalizeMemory(profile(-10, [NaN, -4, 12])), profile2(0, [0, 0, 12]));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
