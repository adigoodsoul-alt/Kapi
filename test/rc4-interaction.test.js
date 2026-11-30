import test from 'node:test';
import assert from 'node:assert/strict';
import {MouseCapture} from '../src/sense/mouse-capture.js';
import {PointerGesture} from '../src/overlay/pointer-gesture.js';
import {RareEvents} from '../src/behavior/rare.js';
import {hold} from '../src/behavior/actions.js';
import {makeScene,layouts,DT} from './helpers.js';

test('native fallback captures only a new press over an interactive body, not a held button entering it',()=>{
  const c=new MouseCapture();
  assert.equal(c.pressEdge(true,true),false);
  assert.equal(c.pressEdge(false,true),false);
  assert.equal(c.pressEdge(true,false),false);
  assert.equal(c.pressEdge(true,true),false);
  assert.equal(c.active,false);
  c.pressEdge(false,true);
  assert.equal(c.pressEdge(true,true),true);
  assert.equal(c.pressEdge(true,true),false);
  assert.equal(c.active,true);
  c.pressEdge(false,true);c.set(false);
  assert.equal(c.pressEdge(false,true),false);
  c.set(true); // DOM arrived first
  assert.equal(c.pressEdge(true,true),false);
});
test('polled pointer samples alone distinguish a pat and a drag, retain the first offset and deduplicate DOM events',()=>{
  const g=new PointerGesture(),anchor={x:100,y:150},point={x:90,y:110};
  assert.equal(g.begin(point,0,anchor),true);
  assert.equal(g.begin({x:120,y:130},10,anchor),false);
  assert.equal(g.update(point,100),null);
  assert.deepEqual(g.release(point,150),{pat:true});
  assert.equal(g.release(point,151),null);
  g.begin(point,200,anchor);
  assert.deepEqual(g.update({x:140,y:40},220),{x:140,y:40,offsetX:10,offsetY:40});
  assert.deepEqual(g.release({x:160,y:30},230),{pat:false});
  assert.equal(g.grab,null);
  g.begin(point,300,anchor);
  assert.equal(g.update(point,549),null);
  assert.ok(g.update(point,550));
  g.cancel();
  assert.equal(g.update(point,600),null);
});
test('press holds an ordinary pet, then a drag follows the first displacement and release falls normally',()=>{
  const {world,pet}=makeScene(layouts(1)[0],{seed:7});
  pet.body.w=88;pet.body.h=52;pet.x=700;pet.standOn(world.floors()[0]);
  pet.start('idle',hold(pet,'idle',60,{look:false}),0);
  pet.setState('idle');
  const g=new PointerGesture(),start={x:pet.x-10,y:pet.y-25},x=pet.x,y=pet.y;
  g.begin(start,0,pet);
  pet.step(DT,{world,hour:12,pointerDown:true,cursor:start});
  assert.equal(pet.x,x);
  const next={x:start.x+120,y:start.y-160};
  const grab=g.update(next,40);
  pet.step(DT,{world,hour:12,pointerDown:true,cursor:next,grab});
  assert.equal(pet.state,'dragged');assert.equal(pet.mode,'held');
  assert.equal(pet.x,x+120);assert.equal(pet.y,y-160);
  g.release(next,60);
  pet.step(DT,{world,hour:12,cursor:next});
  assert.equal(pet.mode,'air');
});
test('ordinary temperament has all appropriate calm activities without bypassing floor, stress or contact constraints',()=>{
  const r=new RareEvents(1),p={ctx:{},mode:'ground',state:'sit',stateTime:2,stateSerial:1,
    script:{name:'sit'},brain:{stress:0,joy:.5,hunger:.3},needs:{energy:.8},
    persona:{playfulness:.5,curiosity:.5,laziness:.5},safeRest:()=>true,time:100,
    x:500,body:{w:88},support:{kind:'floor',x1:0,x2:1000,src:'floor'}};
  assert.deepEqual(r.eligible(p),['scratch','mandarin','bath']);
  p.state='idle';p.script.name='wander';
  assert.deepEqual(r.eligible(p),['sneeze','butterfly']);
  p.x=5;assert.deepEqual(r.eligible(p),['sneeze']);
  p.x=500;p.ctx.gentleHand=true;assert.deepEqual(r.eligible(p),[]);
  p.ctx={};p.brain.hunger=.9;assert.deepEqual(r.eligible(p),[]);
  p.brain.hunger=.3;p.brain.stress=.4;assert.deepEqual(r.eligible(p),[]);
});
test('a short selected bath survives ordinary reconsideration and completes but contact still cancels it',()=>{
  const {world,pet}=makeScene(layouts(1)[0],{seed:7});
  pet.x=700;pet.standOn(world.floors()[0]);
  pet.start('sit',hold(pet,'sit',1.2,{look:false}),0);
  for(let i=0;i<65;i++)pet.step(DT,{world,hour:12});
  pet.brain.hunger=.2;pet.needs.energy=.9;
  pet.rare.next=0;pet.rare.cooldowns.scratch=Infinity;pet.rare.cooldowns.mandarin=Infinity;
  pet.step(DT,{world,hour:12});
  assert.equal(pet.rare.cue,'rare_bath');
  const until=pet.rare.active.until;
  while(pet.time<=until+DT)pet.step(DT,{world,hour:12});
  assert.equal(pet.rare.cue,null);
  assert.equal(pet.habits.rewards.bath.count,1);
  pet.start('sit',hold(pet,'sit',10,{look:false}),0);
  for(let i=0;i<65;i++)pet.step(DT,{world,hour:12});
  pet.rare.next=0;pet.rare.cooldowns.bath=0;
  pet.step(DT,{world,hour:12});
  assert.equal(pet.rare.cue,'rare_bath');
  pet.step(DT,{world,hour:12,grab:{x:pet.x,y:pet.y-20}});
  assert.equal(pet.rare.cue,null);assert.equal(pet.state,'dragged');
  assert.equal(pet.habits.rewards.bath.count,1);
});
test('variety boost is bounded, temporary and yields to physical and urgent needs',()=>{
  const {pet}=makeScene(layouts(1)[0],{seed:1});
  pet.time=600;pet.needs.energy=.8;pet.brain.stress=0;pet.brain.hunger=.4;
  const c={night:false,idleSec:0};
  assert.equal(pet.varietyBias('groom',c),.28);
  pet.activityLast.groom=600;
  assert.equal(pet.varietyBias('groom',c),0);
  assert.equal(pet.varietyBias('play',{...c,quiet:true}),0);
  assert.equal(pet.varietyBias('play',{...c,night:true,idleSec:900}),0);
  pet.brain.hunger=.8;assert.equal(pet.varietyBias('play',c),0);
  pet.brain.hunger=.4;pet.needs.energy=.2;assert.equal(pet.varietyBias('groom',c),0);
});
