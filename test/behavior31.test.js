import test from 'node:test';
import assert from 'node:assert/strict';
import {ACTIONS,nap,hold} from '../src/behavior/actions.js';
import {layouts,makeScene,DT} from './helpers.js';
import {RareEvents} from '../src/behavior/rare.js';
const action=name=>ACTIONS.find(a=>a.name===name);
const scene=(windows=[])=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:73,windows,personality:{
    shyness:.2,laziness:.3,curiosity:.9,playfulness:.5}});
  pet.x=700;pet.standOn(world.floors()[0]);pet.needs.energy=.9;
  return {pet,world};
};
const tick=(pet,world,extra={})=>pet.step(DT,{world,hour:12,...extra});

test('night snack returns directly to sleep without unrelated daytime activity',()=>{
  const {pet,world}=scene();pet.brain.hunger=.779;
  let eaten=false,finished=false,reslept=false;
  for(let i=0;i<100/DT;i++){
    tick(pet,world,{hour:2,idleSec:3600});
    if(pet.state==='eat')eaten=true;
    if(eaten&&pet.state!=='eat')finished=true;
    if(finished){
      assert.equal(pet.script?.name,'nightSleep');
      if(pet.asleep){reslept=true;break;}
    }
  }
  assert.ok(eaten&&reslept);
});

test('night sleep ends at dawn even if owner is absent',()=>{
  const {pet,world}=scene();pet.brain.hunger=.1;
  for(let i=0;i<10/DT;i++)tick(pet,world,{hour:2,idleSec:3600});
  assert.equal(pet.asleep,true);
  tick(pet,world,{hour:7,idleSec:3600});
  assert.equal(pet.asleep,false);
  assert.equal(pet.state,'wake');
});

test('stable lookout provides sustained observation and curiosity relief',()=>{
  const {pet,world}=scene([{id:1,x:500,y:680,w:440,h:220}]);
  pet.time=25;pet.terrain.observe(world.shelves,0);
  pet.needs.curiosity=.95;
  const a=action('explore');
  pet.start('explore',a.run(pet),0,a);
  let watch=0,first=null,last=null;
  for(let i=0;i<50/DT;i++){
    tick(pet,world);
    if(pet.intentPhase==='lookout'){
      first??=pet.needs.curiosity;last=pet.needs.curiosity;watch+=DT;
      assert.equal(pet.support.src,'win:1');
      assert.equal(pet.mode,'ground');
    }
    if(pet.script?.name!=='explore')break;
  }
  assert.ok(watch>=10);
  assert.ok(last<first-.04);
  assert.ok(a.cooldown>=45);
});

test('unsafe support still encourages retreat, while stable fresh lookout does not',()=>{
  const {pet,world}=scene([{id:1,x:500,y:680,w:440,h:220}]);
  pet.standOn(world.shelves.find(s=>s.src==='win:1'));pet.time=30;pet.shelfSince=0;
  pet.terrain.observe(world.shelves,0);pet.needs.energy=.5;
  const d=action('descend');
  assert.ok(d.score(pet)<.65);
  pet.terrain.observe([{...pet.support,y:pet.support.y-10}],30);
  assert.ok(d.score(pet)>.65);
});

test('rare reactions have a bounded global interval and longer dream cooldown',()=>{
  const r=new RareEvents(73);r.next=0;
  const p={ctx:{},mode:'ground',state:'sleep',stateTime:30,stateSerial:1,asleep:true,
    brain:{stress:0,joy:.8,hunger:.2},needs:{energy:.8},persona:{},safeRest:()=>true,time:100};
  r.tick(p);
  assert.equal(r.cue,'rare_dream');
  assert.equal(r.cooldowns.dream-p.time,900);
  assert.ok(r.next-p.time>=46.5&&r.next-p.time<=91.5);
});
