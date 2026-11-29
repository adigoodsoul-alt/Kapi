import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { Animator, previewPeriod } from '../src/render/animator.js';
import { loadSprites } from '../src/render/manifest.js';
import { expression } from '../src/behavior/expression.js';
import { STATES } from '../src/behavior/states.js';
import { layouts, makeScene, DT } from './helpers.js';
import { hold, stroked, greet } from '../src/behavior/actions.js';

const dir = path.resolve('sprites');
const set = loadSprites(dir, STATES);
const names = ['affection','alert','drowsy','scared_motion','wake_motion','walk_motion'];
const source = { affection:'sit', alert:'idle_calm', drowsy:'sit', scared_motion:'scared',
  wake_motion:'wake', walk_motion:'idle_calm' };

function frame(name, i) {
  const a = set.animations[name];
  const p = PNG.sync.read(fs.readFileSync(path.join(dir, a.file)));
  const out = new PNG({width:a.frameW, height:a.frameH});
  PNG.bitblt(p, out, i * a.frameW, 0, a.frameW, a.frameH, 0, 0);
  return out;
}
function opaque(p) {
  const colors = new Set();
  let bottom = -1, count = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    if (!p.data[i + 3]) continue;
    assert.equal(p.data[i + 3], 255, 'hard pixel edges');
    colors.add(p.data.subarray(i, i + 4).toString('hex'));
    bottom = Math.max(bottom, Math.floor(i / 4 / p.width));
    count++;
  }
  return { colors, bottom, count };
}

test('all six new sprite sheets have real distinct poses, hard edges and a stable ground line', () => {
  assert.deepEqual(set.problems, []);
  for (const n of names) {
    const a = set.animations[n];
    const original = set.animations[source[n]];
    assert.equal(a.frameW, original.frameW);
    assert.equal(a.frameH, original.frameH);
    const colors = new Set();
    for (let i = 0; i < original.frames; i++) {
      for (const c of opaque(frame(source[n], i)).colors) colors.add(c);
    }
    const seen = new Set();
    const expectedBottom = opaque(frame(n, 0)).bottom;
    for (let i = 0; i < a.frames; i++) {
      const p = frame(n, i), info = opaque(p);
      assert.equal(info.bottom, expectedBottom, n + ' feet');
      assert.ok(info.count > 100, n);
      for (const c of info.colors) assert.ok(colors.has(c), n + ' palette ' + c);
      seen.add(p.data.toString('base64'));
    }
    assert.ok(seen.size >= 3, n + ' has fewer than three distinct poses');
  }
});

test('new walk has six different leg poses while its upper body is identical', () => {
  const base = frame('idle_calm', 0);
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const p = frame('walk_motion', i);
    const boundary = 22 * p.width * 4;
    assert.deepEqual(p.data.subarray(0, boundary), base.data.subarray(0, boundary));
    seen.add(p.data.subarray(boundary).toString('base64'));
  }
  assert.equal(seen.size, 6);
});

test('expression cues are optional, fall back to original state and never leave stale affection on an interrupt', () => {
  const a = new Animator(() => 0);
  const {pet} = makeScene(layouts(1)[0], {seed: 5});
  pet.state = 'sit'; pet.script = {name:'stroked'}; pet.intentPhase = 'enjoyContact';
  a.apply(set);
  assert.equal(a.update(pet.state, 1, 0, expression(pet)).anim.name, 'affection');
  const legacy = { ...set, animations: Object.fromEntries(Object.entries(set.animations).filter(([n]) => !names.includes(n))) };
  a.apply(legacy);
  assert.equal(a.current().anim.name, 'sit');
  a.apply(set);
  assert.equal(a.current().anim.name, 'affection');
  pet.state = 'fall'; pet.mode = 'air';
  assert.equal(expression(pet), null);
  assert.equal(a.update(pet.state, 2, 0, expression(pet)).anim.name, 'fall');
  pet.state = 'dragged'; pet.mode = 'held';
  assert.equal(expression(pet), null);
  assert.equal(a.update(pet.state, 3, 0, expression(pet)).anim.name, 'dragged');
});

test('actual behavior scripts produce matching expressive cues without changing physical states', () => {
  const {pet, world} = makeScene(layouts(1)[0], {seed: 5});
  pet.start('stroked', stroked(pet), 35);
  pet.step(DT, {world, hour:12});
  assert.equal(pet.state, 'sit');
  assert.equal(expression(pet), 'affection');
  pet.start('greet', greet(pet), 10);
  pet.step(DT, {world, hour:12});
  assert.equal(pet.state, 'idle');
  assert.equal(expression(pet), 'alert');
  pet.needs.energy = 0.1;
  pet.start('nap', hold(pet, 'sit', 20), 0);
  pet.step(DT, {world, hour:12});
  assert.equal(expression(pet), 'drowsy');
  pet.step(DT, {world, hour:12, grab:{x:pet.x,y:pet.y}});
  assert.equal(pet.state, 'dragged');
  assert.equal(expression(pet), null);
});

test('hint changes reset just the visual track, even with the same physical state serial', () => {
  const a = new Animator(() => 0);
  a.apply(set);
  a.update('sit', 1, 0, 'affection');
  assert.equal(a.update('sit', 1, 0.45, 'affection').frame, 2);
  assert.equal(a.update('sit', 1, 0, 'drowsy').frame, 0);
  assert.equal(a.current().anim.name, 'drowsy');
  assert.equal(a.update('sit', 1, 0).anim.name, 'sit');
});

test('loop and next transitions retain elapsed time across uneven render ticks', () => {
  const fixture = { animations:{
    a:{name:'a',frames:2,fps:4,loop:false,next:'b'},
    b:{name:'b',frames:4,fps:4,loop:true},
  }};
  const run = chunks => {
    const a = new Animator(() => 0);
    a.apply(fixture);
    a.update('a', 1, 0);
    for (const dt of chunks) a.update('a',1,dt);
    return [a.current().anim.name,a.current().frame,a.t];
  };
  const one = run([1.2]), many = run([0.3,0.3,0.3,0.3]);
  assert.deepEqual(one.slice(0,2), ['b',2]);
  assert.deepEqual(many.slice(0,2), one.slice(0,2));
  assert.ok(Math.abs(one[2] - many[2]) < 1e-9);
});

test('weighted groups keep the same sequence and remainder with uneven ticks and a fixed RNG', () => {
  const fixture = {animations:{
    g:{name:'g',variants:[{name:'a',weight:1},{name:'b',weight:1}]},
    a:{name:'a',frames:2,fps:4,loop:true},
    b:{name:'b',frames:3,fps:4,loop:true},
  }};
  const run = chunks => {
    let n=0;
    const a = new Animator(() => [0.1,0.9,0.2,0.8][n++ % 4]);
    a.apply(fixture); a.update('g',1,0);
    for (const dt of chunks) a.update('g',1,dt);
    return [a.current().anim.name,a.current().frame,n];
  };
  assert.deepEqual(run([1.8]), run([0.2,0.4,0.6,0.6]));
});

test('one shots hold the last frame in the live animation and have a finite replay period in preview', () => {
  const a = new Animator(() => 0);
  a.apply(set); a.update('wake',1,0,'wake_motion');
  assert.equal(a.update('wake',1,2,'wake_motion').frame,3);
  assert.equal(a.update('wake',1,NaN,'wake_motion').frame,3);
  assert.equal(a.update('wake',2,0,'wake_motion').frame,0);
  assert.equal(previewPeriod(set.animations.wake_motion),1.1);
  assert.equal(previewPeriod(set.animations.walk_motion),Infinity);
});
