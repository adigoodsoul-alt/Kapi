import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {PNG} from 'pngjs';
import {motionAnimations,motionDir} from '../tools/motion-art.js';
import {buildMasterPreview,spec,masterDir} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {Animator} from '../src/render/animator.js';
import {MotionClock,motionHint} from '../src/render/motion.js';
import {STATES} from '../src/behavior/states.js';
import {layouts,makeScene,DT} from './helpers.js';
import {walkTo,leap} from '../src/behavior/actions.js';

function frame(dir,name,i=0){
  const png=PNG.sync.read(fs.readFileSync(path.join(dir,name+'.png')));
  const out=new PNG({width:64,height:64});
  PNG.bitblt(png,out,i*64,0,64,64,0,0);
  return out.data;
}
function withSet(fn){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-motion-'));
  try{
    const out=buildMasterPreview(path.join(dir,'sprites'));
    fn(loadSprites(out,STATES),out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}

test('motion sheets contain 47 palette-safe frames with margins and grounded anchor',()=>{
  const colors=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  let count=0;
  for(const [name,a] of Object.entries(motionAnimations)){
    const png=PNG.sync.read(fs.readFileSync(path.join(motionDir,name+'.png')));
    assert.equal(png.width,a.frames*64);
    assert.equal(png.height,64);
    const seen=new Set();
    for(let i=0;i<a.frames;i++,count++){
      const p=frame(motionDir,name,i);
      let bottom=-1,opaque=0;
      for(let j=0;j<p.length;j+=4){
        assert.ok(colors.has(p.subarray(j,j+4).toString('hex')),name);
        if(!p[j+3])continue;
        const x=j/4%64,y=Math.floor(j/4/64);
        assert.ok(x>0&&x<63&&y>0,name+' clipped');
        bottom=y;opaque++;
      }
      assert.equal(bottom,63,name);
      assert.ok(opaque>300,name);
      seen.add(p.toString('base64'));
    }
    if(a.frames>1)assert.ok(seen.size>1,name);
  }
  assert.equal(count,47);
  const idle=frame(masterDir,'canonical_idle');
  for(const name of ['motion_land','motion_land_heavy','motion_stretch']){
    assert.deepEqual(frame(motionDir,name,motionAnimations[name].frames-1),idle);
  }
});

test('gait depends on distance, not time or draw frequency; legacy stays time-driven',()=>withSet(set=>{
  assert.deepEqual(set.problems,[]);
  assert.equal(set.animations.walk_motion.stride,24);
  const run=(name,chunks)=>{
    const a=new Animator(()=>0);a.apply(set);
    let d=0;
    for(const [dx,dt] of chunks){
      d+=dx;
      a.update(name==='walk_motion'?'walk':name,1,dt,name,{distance:d,scale:2});
    }
    return a.current().frame;
  };
  assert.equal(run('walk_motion',[[24,0.3]]),3);
  assert.equal(run('walk_motion',[[6,0.1],[6,0.1],[12,0.7]]),3);
  assert.equal(run('walk_motion',[[24,0.3],[0,9]]),3);
  assert.equal(run('run',[[52,0.2]]),3);
  assert.equal(run('climb',[[24,1]]),3);
  const a=new Animator(()=>0);a.apply(loadSprites(path.resolve('sprites'),STATES));
  a.update('walk',1,0,'walk_motion',{distance:0,scale:2});
  assert.equal(a.update('walk',1,0.3,'walk_motion',{distance:0,scale:2}).frame,2);
}));

test('motion clock excludes moving support, changes of state, teleport and standing still',()=>{
  const m=new MotionClock();
  const p={x:100,y:900,state:'walk',mode:'ground',facing:1,stateSerial:1,support:{src:'win:1',ox:100}};
  m.sample(p);
  p.x+=10;p.support.ox+=10;m.sample(p);assert.equal(m.distance,0);
  p.x+=2;m.sample(p);assert.equal(m.distance,2);
  m.sample(p);assert.equal(m.distance,2);
  p.x+=100;m.sample(p);assert.equal(m.distance,2);
  p.facing=-1;m.sample(p);assert.equal(m.distance,0);
  p.stateSerial++;p.state='climb';p.mode='climb';m.sample(p);
  p.y-=2;m.sample(p);assert.equal(m.distance,2);
  p.stateSerial++;p.state='fall';p.mode='air';p.support=null;m.sample(p);
  p.y+=10;m.sample(p);assert.equal(m.distance,0);
});

test('real walk and run scripts accumulate only simulated movement',()=>{
  for(const gait of ['walk','run']){
    const {pet,world}=makeScene(layouts(1)[0],{seed:4});
    pet.x=500;pet.standOn(world.floors()[0]);
    pet.start('motion-test',walkTo(pet,pet.x+600,gait),0);
    pet.step(DT,{world,hour:12});
    const m=new MotionClock();m.sample(pet);
    const x=pet.x;
    for(let i=0;i<60;i++){pet.step(DT,{world,hour:12});m.sample(pet);}
    assert.equal(pet.state,gait);
    assert.ok(Math.abs(m.distance-(pet.x-x))<1e-8);
    assert.ok(m.distance>50);
  }
});

test('jump visuals follow the actual physical arc and never restart crouch on landing',()=>withSet(set=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:4});
  pet.x=700;pet.standOn(world.floors()[0]);
  pet.state='jump';assert.equal(motionHint(pet,set),'motion_crouch');
  pet.start('arc-test',leap(pet,150,-715),0);
  const phases=new Set();
  for(let i=0;i<60;i++){
    pet.step(DT,{world,hour:12});
    phases.add(motionHint(pet,set));
    if(pet.state==='land')break;
  }
  for(const name of ['motion_rise','motion_apex','motion_descent','motion_land'])assert.ok(phases.has(name),name);
  assert.ok(!phases.has('motion_crouch'));
  assert.equal(pet.mode,'ground');
  pet.lastFall=351;assert.equal(motionHint(pet,set),'motion_land_heavy');
  pet.state='dragged';assert.equal(motionHint(pet,set),null);
  pet.state='jump';assert.equal(motionHint(pet,{animations:{}}),null);
}));

test('manifest accepts stride only on loops with finite sensible length',()=>withSet((set,out)=>{
  const file=path.join(out,'manifest.json');
  const raw=JSON.parse(fs.readFileSync(file,'utf8'));
  raw.animations.run.stride=-1;
  raw.animations.motion_land.stride=24;
  raw.animations.climb.stride=1000;
  fs.writeFileSync(file,JSON.stringify(raw));
  const bad=loadSprites(out,STATES);
  for(const name of ['run','motion_land','climb'])assert.equal(bad.animations[name].stride,undefined);
  assert.equal(bad.problems.filter(p=>p.msg.startsWith('stride')).length,3);
}));
