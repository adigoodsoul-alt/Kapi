import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {PNG} from 'pngjs';
import {Habits} from '../src/behavior/habits.js';
import {RareEvents} from '../src/behavior/rare.js';
import {expression} from '../src/behavior/expression.js';
import {hold,ACTIONS} from '../src/behavior/actions.js';
import {layouts,makeScene,DT} from './helpers.js';
import {rareAnimations,rareDir} from '../tools/rare-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';

function scene(seed=4){
  const {pet,world}=makeScene(layouts(1)[0],{seed});
  pet.x=700;pet.standOn(world.floors()[0]);
  pet.needs.energy=.8;
  return {pet,world};
}
const step=(p,w,extra={})=>p.step(DT,{world:w,hour:12,...extra});

test('rare sprites: 29 frames, shared palette, stable foot line and multiple poses',()=>{
  let count=0;
  for(const [name,a] of Object.entries(rareAnimations)){
    const png=PNG.sync.read(fs.readFileSync(path.join(rareDir,name+'.png')));
    assert.equal(png.width,a.frames*64);assert.equal(png.height,64);
    const colors=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
    if(name==='rare_mandarin'){colors.add('477a49ff');colors.add('a2ba72ff');}
    const seen=new Set();
    for(let i=0;i<a.frames;i++,count++){
      const p=new PNG({width:64,height:64});PNG.bitblt(png,p,64*i,0,64,64,0,0);
      let bottom=-1,n=0;
      for(let j=0;j<p.data.length;j+=4){
        assert.ok(colors.has(p.data.subarray(j,j+4).toString('hex')),name);
        if(p.data[j+3]){bottom=Math.floor(j/4/64);n++;assert.ok(j/4%64>0&&j/4%64<63);}
      }
      assert.equal(bottom,63,name);assert.ok(n>300,name);
      seen.add(p.data.toString('base64'));
    }
    assert.ok(seen.size>=3,name);
  }
  assert.equal(count,29);
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-rare-'));
  try{
    const set=loadSprites(buildMasterPreview(path.join(tmp,'sprites')),STATES);
    assert.deepEqual(set.problems,[]);
    for(const [n,a] of Object.entries(rareAnimations))assert.equal(set.animations[n].frames,a.frames);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test('session routine learns only bounded aggregate observations; quiet time excluded',()=>{
  const h=new Habits();
  for(let i=0;i<20;i++)h.observe({hour:8,idleSec:5,quiet:false},30);
  assert.equal(h.alertAdjustment(8),0);
  for(let i=0;i<20;i++)h.observe({hour:12,idleSec:600,quiet:false},30);
  assert.equal(h.alertAdjustment(8),.06);
  assert.equal(h.alertAdjustment(12),-.06);
  const before=JSON.stringify(h.bins);
  h.observe({hour:12,idleSec:0,quiet:true},600);
  assert.equal(JSON.stringify(h.bins),before);
  for(let i=0;i<1000;i++)h.observe({hour:8,idleSec:5},30);
  assert.ok(h.bin(8).total<=121);
  assert.equal(h.alertAdjustment(8),0,'unobserved period loses confidence');
  for(let i=0;i<20;i++)h.observe({hour:12,idleSec:600},30);
  const {pet,world}=scene();
  pet.habits=h;
  assert.ok(pet.context({world,hour:8}).alert>pet.context({world,hour:8,quiet:true}).alert);
  assert.equal(pet.context({world,hour:0}).alert,.08);
  assert.deepEqual(Object.keys(pet.memorySnapshot()).sort(),['habits','rest','trust','version']);
  assert.deepEqual(pet.memorySnapshot().habits,h.snapshot());
});

test('completed rewarding actions form modest preferences, interrupted actions do not',()=>{
  const {pet,world}=scene();
  const action=ACTIONS.find(a=>a.name==='play');
  for(let i=0;i<5;i++){
    pet.needs.boredom=.8;
    pet.start('play',hold(pet,'play',2,{look:false}),0,action);
    for(let j=0;j<125;j++)step(pet,world);
  }
  assert.ok(pet.habits.bias('play')>0&&pet.habits.bias('play')<=.06);
  const n=pet.habits.rewards.play.count;
  pet.start('play',hold(pet,'play',20,{look:false}),0,action);
  step(pet,world);
  step(pet,world,{grab:{x:pet.x,y:pet.y-20}});
  assert.equal(pet.habits.rewards.play.count,n);
});

test('rare event cannot start on moving pet, unsafe surface, in quiet mode or during interaction',()=>{
  const {pet,world}=scene();
  pet.start('idle',hold(pet,'idle',30,{look:false}),0);
  for(let i=0;i<80;i++)step(pet,world);
  const r=pet.rare;r.next=0;
  for(const extra of [{quiet:true},{hovered:true},{pointerDown:true}]){
    step(pet,world,extra);assert.equal(r.cue,null);
  }
  step(pet,world);assert.equal(r.cue,'rare_sneeze');
  assert.equal(expression(pet),'rare_sneeze');
  const next=r.next;
  step(pet,world,{grab:{x:pet.x,y:pet.y-20}});
  assert.equal(r.cue,null);assert.equal(expression(pet),null);
  assert.ok(next-pet.time>=89);
});

test('dream does not wake the pet; per-event cooldown survives cancellation',()=>{
  const {pet,world}=scene();
  pet.start('nap-test',hold(pet,'sleep',100,{look:false}),0);pet.asleep=true;
  for(let i=0;i<21/DT;i++)step(pet,world);
  pet.rare.next=0;step(pet,world);
  assert.equal(pet.rare.cue,'rare_dream');assert.equal(pet.asleep,true);
  for(let i=0;i<2/DT;i++)step(pet,world);
  assert.equal(pet.state,'sleep');assert.equal(pet.asleep,true);
  assert.equal(pet.rare.cue,null);
  pet.rare.next=0;step(pet,world);assert.equal(pet.rare.cue,null);
});

test('rare scheduler is reproducible and globally bounded over an hour',t=>{
  const run=seed=>{
    const r=new RareEvents(seed),events=[];
    const p={ctx:{},mode:'ground',state:'sit',stateTime:2,stateSerial:1,
      brain:{stress:0,joy:.8,hunger:.2},needs:{energy:.8},persona:{playfulness:.9},
      script:{name:'sit'},safeRest:()=>true,time:0};
    for(let i=0;i<3600*10;i++){
      p.time=i/10;const before=r.cue;r.tick(p);
      if(r.cue&&!before)events.push([p.time,r.cue]);
    }
    return events;
  };
  const events=run(4);
  assert.deepEqual(events,run(4));
  assert.ok(events.length>=12&&events.length<=40);
  for(let i=1;i<events.length;i++)assert.ok(events[i][0]-events[i-1][0]>=90);
  const mandarin=events.filter(e=>e[1]==='rare_mandarin');
  for(let i=1;i<mandarin.length;i++)assert.ok(mandarin[i][0]-mandarin[i-1][0]>=480-1e-8);
  t.diagnostic('one calm hour: '+events.length+' rare events, '+mandarin.length+' mandarin');
});
