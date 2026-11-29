// A manifest with every kind of mistake gives a readable report and does
// not bring anything down.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { loadSprites, formatProblems } from '../src/render/manifest.js';

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-sprites-'));
}
function png(dir, name, w, h) {
  fs.writeFileSync(path.join(dir, name), PNG.sync.write(new PNG({ width: w, height: h })));
}

test('every kind of mistake is reported, the good parts still load', () => {
  const dir = tmpdir();
  png(dir, 'walk.png', 64, 16);
  png(dir, 'run.png', 50, 16);
  png(dir, 'blink.png', 30, 16);
  png(dir, 'stray.png', 8, 8);
  fs.writeFileSync(path.join(dir, 'fake.png'), 'not a png at all');
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    scale: 0,
    defaults: { fps: 10, loop: true },
    animations: {
      walk: { frames: 8 },
      run: { frames: 6, fps: 14 },               // 50 px not divisible by 6
      jump: { frames: 6, loop: false },          // no jump.png
      blink: { frames: 3, loop: false, next: 'idel' }, // broken next
      idle: { variants: ['walk', 'nope'] },      // unknown variant
      nap: { frames: 'x' },                      // not a number
      eat: { frames: 2, fsp: 3, file: 'walk.png' }, // typo in a field
      fake: { frames: 1 },                       // not a PNG
      group2: { variants: { idle: 1 } },         // nested group
    },
  }));

  const r = loadSprites(dir, ['idle', 'walk', 'climb']);
  const text = formatProblems(r.problems);
  const has = (anim, re) => assert.ok(
    r.problems.some(p => p.anim === anim && re.test(p.msg)), `no problem for ${anim} matching ${re}\n${text}`);

  has(null, /scale/);
  has('run', /50px.*не делится на 6/);
  has('jump', /jump\.png не найден/);
  has('blink', /несуществующую анимацию "idel"/);
  has('idle', /неизвестный вариант "nope"/);
  has('nap', /frames/);
  has('eat', /"fsp"/);
  has('fake', /не PNG/);
  has('group2', /сам является группой/);
  has('climb', /нет анимации/);
  has(null, /stray\.png не используется/);

  assert.equal(r.scale, 3, 'bad scale falls back to 3');
  assert.deepEqual(Object.keys(r.animations).sort(), ['blink', 'eat', 'idle', 'walk']);
  assert.equal(r.animations.walk.frameW, 8);
  assert.equal(r.animations.walk.frameH, 16);
  assert.equal(r.animations.blink.next, null, 'broken next is dropped');
  assert.deepEqual(r.animations.idle.variants.map(v => v.name), ['walk']);
  assert.match(text, /ОШИБКА/);
});

test('weights, defaults and derived file names', () => {
  const dir = tmpdir();
  png(dir, 'a.png', 40, 10);
  png(dir, 'shared.png', 30, 12);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    defaults: { fps: 7, loop: false },
    animations: {
      a: { frames: 4, next: 'b' },
      b: { frames: 3, file: 'shared.png', loop: true, fps: 2 },
      g: { variants: { a: 3, b: 1 } },
    },
  }));
  const r = loadSprites(dir);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.animations.a, { name: 'a', file: 'a.png', frames: 4, fps: 7, loop: false, next: 'b', frameW: 10, frameH: 10, width: 40, height: 10 });
  assert.equal(r.animations.b.frameW, 10);
  assert.deepEqual(r.animations.g.variants, [{ name: 'a', weight: 3 }, { name: 'b', weight: 1 }]);
});

test('broken JSON, missing manifest, missing folder: a report, no crash', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'manifest.json'), '{ "animations": { "walk": { "frames": 8, } }');
  let r = loadSprites(dir);
  assert.match(r.problems[0].msg, /JSON/);
  assert.deepEqual(r.animations, {});

  r = loadSprites(tmpdir(), ['idle']);
  assert.ok(r.problems.some(p => /нет файла/.test(p.msg)));
  assert.ok(r.problems.some(p => p.anim === 'idle'));

  r = loadSprites(path.join(tmpdir(), 'does-not-exist'));
  assert.deepEqual(r.animations, {});
});

test('the real sprite folder loads without errors', () => {
  const r = loadSprites(path.resolve('sprites'));
  const errors = r.problems.filter(p => p.level === 'error');
  assert.deepEqual(errors, [], formatProblems(r.problems));
});
