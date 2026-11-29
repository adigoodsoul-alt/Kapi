import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PNG } from 'pngjs';
import { restDir, restAnimations, restTransitions } from '../tools/rest-art.js';
import { buildMasterPreview, masterDir, spec } from '../tools/master-art.js';
import { loadSprites } from '../src/render/manifest.js';
import { Animator } from '../src/render/animator.js';
import { SpriteBank } from '../src/render/sprites.js';
import { STATES } from '../src/behavior/states.js';

function frame(dir,name,i=0) {
  const png=PNG.sync.read(fs.readFileSync(path.join(dir,name+'.png')));
  const out=new PNG({width:64,height:64});
  PNG.bitblt(png,out,i*64,0,64,64,0,0);
  return out.data;
}
const r=(name,i)=>frame(restDir,name,i);
const original=frame(masterDir,'canonical_idle');

test('44 rest frames retain the canonical palette, opacity, ground contact and visible variation',()=>{
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  let count=0;
  for(const [name,a] of Object.entries(restAnimations)) {
    const png=PNG.sync.read(fs.readFileSync(path.join(restDir,name+'.png')));
    assert.equal(png.width,a.frames*64);
    assert.equal(png.height,64);
    const seen=new Set();
    for(let i=0;i<a.frames;i++,count++) {
      const p=r(name,i);
      let bottom=-1,opaque=0;
      for(let j=0;j<p.length;j+=4) {
        assert.ok(palette.has(p.subarray(j,j+4).toString('hex')),name);
        if(p[j+3]) { bottom=Math.floor(j/4/64); opaque++; }
      }
      assert.equal(bottom,63,name);
      assert.ok(opaque>300,name);
      seen.add(p.toString('base64'));
    }
    assert.ok(seen.size>1,name);
  }
  assert.equal(count,44);
});

test('rest transitions share exact endpoints with stationary poses',()=>{
  assert.deepEqual(r('rest_sit_down',0),original);
  assert.deepEqual(r('rest_sit_down',3),r('sit',0));
  assert.deepEqual(r('rest_stand_up',0),r('sit',0));
  assert.deepEqual(r('rest_stand_up',3),original);
  assert.deepEqual(r('rest_lie_idle',0),original);
  assert.deepEqual(r('rest_lie_sit',0),r('sit',0));
  assert.deepEqual(r('rest_lie_idle',3),r('sleep',0));
  assert.deepEqual(r('rest_lie_sit',3),r('sleep',0));
  assert.deepEqual(r('rest_wake',0),r('sleep',0));
  assert.deepEqual(r('rest_wake',3),original);
  for(const name of ['rest_breathe','rest_blink','rest_ears']) {
    assert.deepEqual(r(name,0),original);
    assert.deepEqual(r(name,restAnimations[name].frames-1),original);
    for(let i=0;i<restAnimations[name].frames;i++) {
      assert.deepEqual(r(name,i).subarray(53*64*4),original.subarray(53*64*4));
    }
  }
});

function withSet(fn) {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-rest-'));
  try {
    const dir=buildMasterPreview(path.join(tmp,'sprites'));
    fn(loadSprites(dir,STATES),dir);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

test('rest preview retains legacy physical body size, wake and landing timing',()=>withSet((set)=>{
  const old=loadSprites(path.resolve('sprites'),STATES);
  assert.deepEqual(set.problems,[]);
  assert.deepEqual(set.transitions,restTransitions);
  const bank=new SpriteBank();
  for(const scale of [2,4,6]) {
    bank.set=old;const before=bank.bodySize(scale);
    bank.set=set;assert.deepEqual(bank.bodySize(scale),before);
  }
  for(const key of ['wake','land','land_soft','land_splat']) assert.deepEqual(set.animations[key],old.animations[key]);
  assert.equal(set.animations.sit.frameW,64);
  assert.equal(set.animations.sleep.frameH,64);
  assert.equal(set.animations.rest_wake.frames/set.animations.rest_wake.fps,old.animations.wake.frames/old.animations.wake.fps);
}));

test('animator plays a complete rest cycle and hands off with carried time',()=>withSet(set=>{
  const a=new Animator(()=>0); a.apply(set);
  assert.equal(a.update('idle',1,0).anim.name,'rest_breathe');
  assert.equal(a.update('sit',2,0).anim.name,'rest_sit_down');
  assert.equal(a.update('sit',2,0.65).anim.name,'sit');
  assert.ok(Math.abs(a.t-0.15)<1e-9);
  assert.equal(a.update('sleep',3,0).anim.name,'rest_lie_sit');
  assert.equal(a.update('sleep',3,0.8).anim.name,'sleep');
  assert.equal(a.update('wake',4,0,'wake_motion').anim.name,'rest_wake');
  assert.equal(a.update('wake',4,0.7,'wake_motion').frame,3);
  assert.equal(a.update('groom',5,0).anim.name,'groom');
}));

test('rest transitions yield immediately to motion, physical interrupts and expression cues',()=>withSet(set=>{
  for(const next of ['fall','dragged','walk','run','jump','scared']) {
    const a=new Animator(()=>0);a.apply(set);
    a.update('idle',1,0);
    a.update('sit',2,0);
    assert.equal(a.current().anim.name,'rest_sit_down');
    a.update('sit',2,0.1);
    assert.equal(a.update(next,3,0).anim.name,next);
  }
  const a=new Animator(()=>0);a.apply(set);
  a.update('idle',1,0);
  assert.equal(a.update('sit',2,0,'drowsy').anim.name,'drowsy');
  assert.equal(a.update('sleep',3,0).anim.name,'sleep');
  a.apply(set,x=>x.name!=='rest_wake');
  assert.equal(a.update('wake',4,0,'wake_motion').anim.name,'wake_motion');
}));

test('manifest rejects unsafe, looping or incorrectly chained transitions; legacy has none',()=>withSet((set,dir)=>{
  const file=path.join(dir,'manifest.json');
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  data.transitions={ 'idle:walk':'rest_stand_up','idle:sit':'rest_breathe',
    'sit:idle':'rest_sit_down','sleep:wake':'missing','sit:sleep':'rest_lie_sit' };
  fs.writeFileSync(file,JSON.stringify(data));
  const invalid=loadSprites(dir,STATES);
  assert.deepEqual(invalid.transitions,{'sit:sleep':'rest_lie_sit'});
  assert.equal(invalid.problems.filter(x=>x.msg.startsWith('переход пропущен')).length,4);
  assert.equal(loadSprites(path.resolve('sprites'),STATES).transitions,undefined);
}));
