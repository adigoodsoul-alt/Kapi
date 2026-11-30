import test from 'node:test';
import assert from 'node:assert/strict';
import {makeScene,layouts,DT} from './helpers.js';
import {ACTIONS,hold,meal} from '../src/behavior/actions.js';
import {RareEvents} from '../src/behavior/rare.js';
import {MicroEvents} from '../src/behavior/micro.js';
import {Encounters} from '../src/behavior/encounters.js';
import {expression} from '../src/behavior/expression.js';
import {livingHint,propHint} from '../src/render/props.js';
import {AnimationStats,mergeStats} from '../src/render/animation-stats.js';

const setup=()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:7});
  pet.x=700;pet.standOn(world.floors()[0]);
  return {pet,world};
};
const tick=(pet,world,extra={})=>pet.step(DT,{world,hour:12,...extra});
test('ordinary hungry pet prioritizes a full visible melon meal over exploration',()=>{
  const {pet,world}=setup();
  pet.brain.hunger=.6;
  pet.ctx=pet.context({world,hour:12});
  assert.equal(pet.bestAction(pet.ctx).action.name,'eat');
  const a=ACTIONS.find(a=>a.name==='eat');
  pet.start('eat',meal(pet),0,a);
  const bank={set:{animations:{living_chew:{name:'living_chew',frameW:64}}},image:a=>a};
  const stages=new Set();
  let seconds=0,satisfied=false;
  for(let i=0;i<15/DT;i++){
    tick(pet,world);
    if(pet.script?.name!=='eat')break;
    if(pet.state==='eat'){
      seconds+=DT;
      const name=livingHint(pet,expression(pet),bank);
      assert.equal(name,'living_chew');
      const prop=propHint(pet,{anim:bank.set.animations[name]},false,{muzzleX:50},true);
      stages.add(prop.key.split(':')[1]);
    }else if(expression(pet)==='daily_satisfied')satisfied=true;
  }
  assert.ok(seconds>=8&&seconds<=12.02);
  assert.deepEqual([...stages],['0','1','2']);
  assert.ok(satisfied);assert.ok(pet.brain.hunger<.1);assert.equal(pet.mealRate,null);
});
test('grab cancels a meal and resets its consumption rate',()=>{
  const {pet,world}=setup();pet.brain.hunger=.5;
  pet.start('eat',meal(pet),0);tick(pet,world);
  assert.ok(pet.mealRate>0);
  tick(pet,world,{grab:{x:pet.x,y:pet.y-25}});
  assert.equal(pet.mealRate,null);assert.equal(pet.state,'dragged');assert.equal(pet.dailyCue,null);
});
test('micro reactions run independently of rare scene clock and cancel on contact',()=>{
  const {pet,world}=setup();
  pet.start('idle',hold(pet,'idle',100,{look:false}),0);
  pet.rare.next=Infinity;pet.encounters.next=Infinity;
  for(let i=0;i<80;i++)tick(pet,world);
  pet.micro.next=0;tick(pet,world);
  assert.ok(['daily_sniff','motion_stretch'].includes(expression(pet)));
  assert.ok(pet.micro.next-pet.time>=15&&pet.micro.next-pet.time<=42);
  assert.equal(pet.rare.cue,null);
  tick(pet,world,{hovered:true});
  assert.equal(pet.micro.cue,null);
});
test('long scenes have their requested ranges, no overlapping micro reaction and bounded cooldown',()=>{
  const r=new RareEvents(1),micro=new MicroEvents(1);
  const p={ctx:{},mode:'ground',state:'sit',stateTime:2,stateSerial:1,time:100,
    script:{name:'sit'},brain:{stress:0,joy:.6,hunger:.3},needs:{energy:.8},persona:{},
    x:500,body:{w:88},support:{kind:'floor',x1:0,x2:1000,src:'floor'},safeRest:()=>true,
    rare:r,micro,encounters:{object:null}};
  for(const [name,min,max] of [['bath',15,30],['mandarin',8,15],['butterfly',10,20]]){
    p.state=name==='butterfly'?'idle':'sit';r.active=null;r.next=0;
    r.cooldowns=Object.fromEntries(r.eligible(p).filter(n=>n!==name).map(n=>[n,Infinity]));
    r.tick(p);
    assert.equal(r.active.name,name);assert.ok(r.active.until-p.time>=min&&r.active.until-p.time<=max);
    micro.next=0;micro.tick(p);assert.equal(micro.cue,null);
    assert.equal(r.cooldowns[name],p.time+240);
  }
});
test('independent butterfly can appear for a moderately curious pet without bypassing quiet or contact',()=>{
  const e=new Encounters(1),p={ctx:{},mode:'ground',state:'idle',script:{name:'idle'},time:200,
    persona:{curiosity:.56},needs:{energy:.8},brain:{stress:0,hunger:.2},rare:{active:null},micro:{active:null},
    support:{kind:'floor',x1:0,x2:1600,y:900,src:'floor'},body:{w:88},x:700};
  e.next=0;p.ctx.quiet=true;e.tick(p);assert.equal(e.object,null);
  p.ctx={hovered:true};e.tick(p);assert.equal(e.object,null);
  p.ctx={};for(let i=0;i<20&&!e.object;i++){p.time+=60;e.tick(p);}
  assert.ok(e.object);assert.equal(e.object.until-e.object.started,45);
});
test('statistics count visible track and prop entries, not frames, with bounded validated delta batches',()=>{
  const s=new AnimationStats(),total={tracks:Object.create(null),scenes:Object.create(null)};
  s.sample('living_chew',['melon'],.1,true);s.sample('living_chew',['melon'],.1,true);
  mergeStats(total,s.drain(),['living_chew','sit']);
  s.sample('living_chew',['melon'],.1,true);s.sample('sit',[],.1,true);
  s.sample('sit',[],.1,false);s.sample('living_chew',['melon'],.1,true);
  mergeStats(total,s.drain(),['living_chew','sit']);
  assert.equal(total.tracks.living_chew.starts,2);
  assert.equal(total.scenes.melon.starts,2);
  assert.ok(Math.abs(total.scenes.melon.seconds-.4)<1e-9);
  mergeStats(total,{tracks:{sit:{starts:2,seconds:1000},evil:{starts:1,seconds:1}}},['sit']);
  assert.equal(total.tracks.sit.starts,1);assert.equal(total.tracks.evil,undefined);
});
