import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { repairPersonality } from '../src/behavior/personality.js';
import { CaretWatchdog } from '../src/sense/caret-watchdog.js';
import { MouseCapture } from '../src/sense/mouse-capture.js';
import { SpriteBank } from '../src/render/sprites.js';
import { makeScene, layouts, DT } from './helpers.js';

test('personality repair preserves valid traits and replaces invalid numbers', () => {
  const saved = { shyness: 0.3, laziness: -1, curiosity: NaN, playfulness: 0.9, seed: 42 };
  const { personality, repaired } = repairPersonality(saved, () => 0.5);
  assert.equal(repaired, true);
  assert.deepEqual(personality, { shyness: 0.3, laziness: 0.5, curiosity: 0.5, playfulness: 0.9, seed: 42 });
  assert.equal(repairPersonality(personality).repaired, false);
  assert.equal(repairPersonality(null, () => 0.5).repaired, true);
});

test('watchdog restarts a hung worker without overlapping or accepting stale messages', () => {
  let time = 0;
  const children = [], spots = [];
  const watchdog = new CaretWatchdog({
    now: () => time, timeout: 100, retry: 50, log: () => {},
    onSpot: spot => spots.push(spot),
    spawn: () => {
      const child = new EventEmitter();
      child.pid = children.length + 1;
      child.kills = 0;
      child.kill = () => { child.kills++; };
      children.push(child);
      return child;
    },
  });
  watchdog.setEnabled(true);
  const first = children[0];
  time = 80;
  first.emit('message', { spot: { x: 5 } });
  time = 179;
  watchdog.tick();
  assert.equal(first.kills, 0);
  time = 180;
  watchdog.tick();
  assert.equal(first.kills, 1);
  first.emit('message', { spot: { x: 99 } });
  assert.deepEqual(spots, [{ x: 5 }, null]);
  time = 300;
  watchdog.tick();
  assert.equal(children.length, 1);
  first.emit('exit');
  time = 350;
  watchdog.tick();
  assert.equal(children.length, 2);
  first.emit('close');
  assert.equal(watchdog.child, children[1]);
  watchdog.setEnabled(false);
  children[1].emit('exit');
  time = 1000;
  watchdog.tick();
  assert.equal(children.length, 2);
});

test('lost mouseup releases capture after grace, never while the button is down', () => {
  const capture = new MouseCapture(200);
  capture.set(true);
  assert.equal(capture.sample(false, 0), false);
  assert.equal(capture.sample(true, 199), false);
  assert.equal(capture.sample(false, 200), false);
  assert.equal(capture.sample(false, 399), false);
  assert.equal(capture.sample(false, 400), true);
  assert.equal(capture.active, false);
  assert.equal(capture.sample(false, 500), false);
});

test('an older sprite load cannot overwrite a newer completed load', async () => {
  const pending = new Map();
  const original = globalThis.Image;
  globalThis.Image = class {
    naturalWidth=10;naturalHeight=10;
    decode() { return new Promise(resolve => pending.set(this.src, resolve)); }
  };
  try {
    const bank = new SpriteBank();
    bank.measure = () => {};
    const old = { animations: { idle: { file: 'old.png',width:10,height:10 } } };
    const fresh = { animations: { idle: { file: 'fresh.png',width:10,height:10 } } };
    const a = bank.apply(old, 'file:///test', 1);
    const b = bank.apply(fresh, 'file:///test', 2);
    pending.get('file:///test/fresh.png?v=2')();
    assert.equal(await b, true);
    pending.get('file:///test/old.png?v=1')();
    assert.equal(await a, false);
    assert.equal(bank.set, fresh);
    assert.ok(bank.image(fresh.animations.idle));
  } finally { globalThis.Image = original; }
});

test('24 simulated hours keep needs finite and pet inside the screen', { timeout: 120000 }, () => {
  const { pet, world } = makeScene(layouts(1)[0], { seed: 71 });
  for (let i = 0; i < 24 * 3600 * 60; i++) {
    pet.step(DT, { world, hour: i * DT / 3600, idleSec: i * DT, cursor: null });
    if (i % 60 === 0) {
      assert.ok(world.inBounds(pet.x, pet.y));
      for (const value of Object.values(pet.needs)) assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
      for (const value of [pet.brain.trust, pet.brain.joy, pet.brain.stress, pet.brain.hunger, pet.brain.attentionDebt]) {
        assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
      }
    }
  }
});
