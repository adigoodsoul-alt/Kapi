import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {makeScene,layouts,DT} from './helpers.js';
import {hold,selfPlay} from '../src/behavior/actions.js';
import {RareEvents} from '../src/behavior/rare.js';
import {MicroEvents} from '../src/behavior/micro.js';
import {Habits} from '../src/behavior/habits.js';
import {ActivityStats} from '../src/behavior/activity-stats.js';
import {AnimationStats} from '../src/render/animation-stats.js';
import {StatsStore} from '../src/render/stats-store.js';
import {motionHint} from '../src/render/motion.js';

const fixture=()=>{const {pet,world}=makeScene(layouts(1)[0],{seed:7});
  pet.x=700;pet.standOn(world.floors()[0]);return {pet,world};};
test('long mandarin scene has bounded benefit independent of its visual duration',()=>{
  for(const duration of [8,15]){
    const r=new RareEvents(1),p={ctx:{},mode:'ground',state:'sit',stateTime:2,stateSerial:1,time:100,
      brain:{stress:0,joy:.6,hunger:.2},needs:{energy:.8},persona:{},script:{name:'sit'},
      support:{kind:'floor',x1:0,x2:1500,src:'floor'},x:700,body:{w:88},safeRest:()=>true,
      habits:new Habits(),activityStats:new ActivityStats()};
    r.active={name:'mandarin',serial:1,src:'floor',started:100,until:100+duration,before:.4};
    for(let i=1;i<=duration*60+1;i++){p.time=100+i/60;r.tick(p,DT);}
    assert.ok(p.brain.joy-.6<=.075001&&p.brain.joy-.6>.07);
    assert.ok(p.habits.rewards.mandarin.mean<.65);
    assert.equal(p.activityStats.rows.rare_mandarin.completed,1);
  }
});
test('scratch cooldown is shared across rare and micro clocks',()=>{
  const r=new RareEvents(1),m=new MicroEvents(1),p={ctx:{},mode:'ground',state:'sit',stateTime:2,
    stateSerial:1,time:100,script:{name:'sit'},brain:{stress:0,joy:.5,hunger:.2},needs:{energy:.8},
    persona:{},support:{kind:'floor',x1:0,x2:1500,src:'floor'},x:700,body:{w:88},
    safeRest:()=>true,rare:r,micro:m,encounters:{object:null}};
  r.next=0;r.cooldowns.mandarin=Infinity;r.cooldowns.bath=Infinity;r.tick(p);
  assert.equal(r.active.name,'scratch');
  r.cancel(p);m.next=0;m.tick(p);assert.equal(m.active.name,'yawn');
  m.cancel(p);p.time=200;m.next=0;m.last='yawn';m.tick(p);
  assert.equal(m.active.name,'scratch');assert.equal(r.cooldowns.scratch,290);
  m.cancel(p);r.next=0;r.tick(p);assert.equal(r.active,null);
});
test('bath gives immediate relief but cannot exceed its fixed benefit budget',()=>{
  const r=new RareEvents(1),p={ctx:{},mode:'ground',state:'sit',stateTime:2,stateSerial:1,time:100,
    brain:{stress:.25,joy:.6,hunger:.2},needs:{energy:.8},persona:{},script:{name:'sit'},
    support:{kind:'floor',x1:0,x2:1500,src:'floor'},x:700,body:{w:88},safeRest:()=>true};
  r.active={name:'bath',serial:1,src:'floor',started:100,until:130};
  for(let i=1;i<=1800;i++){
    p.time=100+i/60;r.tick(p,DT);
    if(i===60)assert.ok(.25-p.brain.stress>.01);
  }
  assert.ok(Math.abs(.25-p.brain.stress-.09)<1e-8);
});
test('roll hint lasts only a single short phase then ordinary play continues',()=>{
  const {pet,world}=fixture();
  pet.needs.energy=.9;pet.rare.next=Infinity;pet.micro.next=Infinity;
  pet.start('play',selfPlay(pet),0);let roll=0,continued=0;
  const set={animations:{play_roll:{frames:6,fps:5}}};
  for(let i=0;i<900;i++){
    pet.step(DT,{world,hour:12});
    if(pet.script?.name!=='play')break;
    if(motionHint(pet,set)==='play_roll')roll+=DT;
    if(pet.intentPhase==='playContinue'){continued+=DT;assert.notEqual(motionHint(pet,set),'play_roll');}
  }
  assert.ok(roll>=1.19&&roll<=1.22);assert.ok(continued>0);
});
test('activity counters distinguish completion from interruption and use fixed vocabulary',()=>{
  const {pet,world}=fixture();pet.rare.next=Infinity;pet.micro.next=Infinity;
  pet.start('sit',hold(pet,'sit',.2,{look:false}),0);
  for(let i=0;i<20;i++)pet.step(DT,{world,hour:12});
  assert.equal(pet.activityStats.rows.action_sit.completed,1);
  pet.start('groom',hold(pet,'groom',5,{look:false}),0);
  pet.endScript();
  assert.equal(pet.activityStats.rows.action_groom.cancelled,1);
  pet.activityStats.add('action','not_allowed','starts');
  assert.equal(pet.activityStats.rows.action_not_allowed,undefined);
});
test('stats preserve exactly one previous sanitized session and count effects',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-stats-'));
  try{
    const old={version:1,tracks:{sit:{starts:3,seconds:3600}},privateField:'discard'};
    fs.writeFileSync(path.join(dir,'animation-stats.json'),JSON.stringify(old));
    const s=new AnimationStats();s.sample('sit',[],.1,true,['doubleHeart','unknown']);
    const store=new StatsStore(dir);
    assert.ok(store.save({...s.drain(),activities:{action_sit:{starts:1,completed:0,bad:7},bad:{starts:1}}},['sit']));
    const prev=()=>JSON.parse(fs.readFileSync(store.previous,'utf8'));
    assert.deepEqual(prev().tracks,old.tracks);assert.equal(prev().privateField,undefined);
    assert.equal(store.total.effects.doubleHeart.starts,1);
    assert.equal(store.total.effects.unknown,undefined);
    assert.equal(store.total.activities.action_sit.bad,undefined);
    assert.ok(store.save({tracks:{sit:{starts:1,seconds:.2}}},['sit']));
    assert.deepEqual(prev().tracks,old.tracks);
    const next=new StatsStore(dir);
    assert.ok(next.save({tracks:{sit:{starts:1,seconds:.1}}},['sit']));
    assert.equal(prev().tracks.sit.starts,2);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
