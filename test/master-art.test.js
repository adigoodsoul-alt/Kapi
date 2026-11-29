import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { readMasterPixels, masterDir, spec, buildMasterPreview } from '../tools/master-art.js';
import { loadSprites } from '../src/render/manifest.js';
import { STATES } from '../src/behavior/states.js';

test('master PNGs match the approved normalized pixel payload exactly', () => {
  const raw = readMasterPixels();
  const palette = ['00000000', ...spec.palette.map(v => v.slice(1) + 'ff')];
  let f = 0;
  for (const [name, s] of [...Object.entries(spec.animations), ['canonical_idle', { frames: 1 }]]) {
    const png = PNG.sync.read(fs.readFileSync(path.join(masterDir, name + '.png')));
    assert.equal(png.width, s.frames * 64);
    assert.equal(png.height, 64);
    const poses = new Set();
    for (let j = 0; j < s.frames; j++, f++) {
      let bottom = -1, opaque = 0;
      const indices = raw.subarray(f * 4096, (f + 1) * 4096);
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const i = (y * png.width + j * 64 + x) * 4;
        const index = indices[y * 64 + x];
        assert.equal(png.data.subarray(i, i + 4).toString('hex'), palette[index]);
        if (index) {
          bottom = y;
          opaque++;
          assert.ok(x >= 8 && x < 56 && y >= 20, name + ' has clipped/stray pixels');
        }
      }
      assert.equal(bottom, 63, name + ' ground line');
      assert.ok(opaque > 300, name + ' visible body');
      poses.add(indices.toString('base64'));
    }
    assert.equal(poses.size, s.frames, name + ' unique frames');
  }
  assert.equal(f, 30);
});

test('isolated master preview resolves every legacy state and refuses existing destination', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-master-'));
  try {
    const out = buildMasterPreview(path.join(temp, 'sprites'));
    const loaded = loadSprites(out, STATES);
    assert.deepEqual(loaded.problems, []);
    for (const name of STATES) assert.ok(loaded.animations[name], name);
    for (const [name, v] of Object.entries(spec.animations)) {
      const a = loaded.animations[name];
      assert.equal(a.frameW, 64);
      assert.equal(a.frameH, 64);
      assert.equal(a.frames, v.frames);
      assert.equal(a.fps, v.fps);
      assert.equal(a.loop, v.loop);
    }
    // Keep the old idle frame geometry: changing it currently changes physics.
    const legacy = loadSprites(path.resolve('sprites'), STATES);
    assert.equal(loaded.animations.idle_calm.frameW, legacy.animations.idle_calm.frameW);
    assert.equal(loaded.animations.idle_calm.frameH, legacy.animations.idle_calm.frameH);
    assert.deepEqual(fs.readFileSync(path.join(out, 'idle_calm.png')), fs.readFileSync('sprites/idle_calm.png'));
    assert.throws(() => buildMasterPreview(out), /already exists/);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});
