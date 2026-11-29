import test from 'node:test';
import assert from 'node:assert/strict';
import {Continuity} from '../src/behavior/continuity.js';
import {Brain} from '../src/behavior/brain.js';
import {ACTIONS,hold,companionship} from '../src/behavior/actions.js';
import {layouts,makeScene,DT} from './helpers.js';

const scene=()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:73,personality:{
    shyness:.4,laziness:.5,curiosity:.6,playfulness:.7}});
  pet.x=700;pet.standOn(world.floors()[0]);
  pet.needs.energy=.8;pet.brain.hunger=.1;pet.brain.memory.trust=.9;
  return {pet,world};
};
const tick=(p,w,extra={})=>p.step(DT,{world:w,hour:12,idleSec:60,...extra});

test('continuity learns only bounded allowed pairs, expires, and cannot bias urgent needs',()=>{
  const c=new Continuity();
  for(let i=0;i<100;i++){
    c.finish('play',null,0,i*60);
    const predecessor=c.take(i*60+1);
    c.finish('sit',predecessor,.8,i*60+2);
  }
  c.finish('play',null,0,6000);
  assert.ok(c.bias('sit',6001)>.02);
  assert.ok(c.bias('sit',6001)<=.08);
  assert.equal(c.bias('eat',6001),0);
  assert.equal(c.bias('nap',6001),0);
  assert.equal(c.bias('sit',6031),0);
  assert.equal(c.pairs['play:sit'].count,20);
  c.clear();assert.equal(c.bias('sit',6001),0);
  for(let i=0;i<100;i++)c.finish('eat','__proto__',1,i);
  assert.deepEqual(Object.keys(c.pairs),['play:sit']);
});

test('actual completed scripts teach a pair; interruption destroys the chain',()=>{
  const {pet:p,world:w}=scene();
  const a=name=>ACTIONS.find(x=>x.name===name);
  p.start('play',hold(p,'play',.1,{look:false}),0,a('play'));
  p.dt=DT;p.ctx=p.context({world:w,hour:12});
  // Limit candidate choice during this test to exercise the real think path.
  p.bestAction=()=>null;
  for(let i=0;i<20;i++)tick(p,w);
  assert.equal(p.continuity.previous.name,'play');
  p.start('sit',hold(p,'sit',2,{look:false}),0,a('sit'));
  for(let i=0;i<130;i++)tick(p,w);
  assert.equal(p.continuity.pairs['play:sit'].count,1);
  p.start('play',hold(p,'play',5,{look:false}),0,a('play'));
  tick(p,w);tick(p,w,{grab:{x:p.x,y:p.y-20}});
  assert.equal(p.continuity.previous,null);
  assert.equal(p.continuity.pairs['play:sit'].count,1);
  assert.equal(p.memorySnapshot().continuity,undefined);
});

test('repeated frightening events produce cautious mood that recovers without trust loss',()=>{
  const b=new Brain({version:2,trust:.8});
  const p={state:'sit',asleep:false,mode:'ground'};
  b.startled();
  for(let i=0;i<5/DT;i++)b.tick(p,DT);
  b.startled();
  for(let i=0;i<5/DT;i++)b.tick(p,DT);
  assert.equal(b.mood,'cautious');
  for(let i=0;i<90/DT;i++)b.tick(p,DT);
  assert.equal(b.mood,'neutral');assert.equal(b.trust,.8);
});

test('completed companionship adapts within a bounded duration; aborted visit cannot train it',()=>{
  const {pet:p,world:w}=scene();
  p.needs.social=.9;
  p.cursorInterest=2;
  const a=ACTIONS.find(x=>x.name==='companionship');
  const cursor={x:950,y:p.y-50,vx:0,vy:0};
  const input={cursor,idleSec:3};
  p.bestAction=()=>null;
  p.start(a.name,companionship(p),0,a);
  for(let i=0;i<20/DT;i++){tick(p,w,input);if(!p.script)break;}
  assert.equal(p.continuity.company.count,1);
  const trust=p.brain.trust;
  p.start(a.name,companionship(p),0,a);
  tick(p,w,input);tick(p,w,{...input,typing:{kind:'caret',x:1200,y:500}});
  assert.equal(p.continuity.company.count,1);
  assert.equal(p.brain.trust,trust);
  for(let i=0;i<100;i++)p.continuity.learnCompany(1);
  assert.ok(p.continuity.companyDuration()>8&&p.continuity.companyDuration()<=10);
  for(let i=0;i<100;i++)p.continuity.learnCompany(-1);
  assert.ok(p.continuity.companyDuration()>=6&&p.continuity.companyDuration()<8);
});
