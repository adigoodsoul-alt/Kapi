import test from 'node:test';
import assert from 'node:assert/strict';
import {ACTIONS,hold} from '../src/behavior/actions.js';
import {Brain} from '../src/behavior/brain.js';
import {layouts,makeScene,DT} from './helpers.js';

const action=name=>ACTIONS.find(a=>a.name===name);
const scene=()=>makeScene(layouts(1)[0],{seed:42,personality:{
  shyness:.3,laziness:.85,curiosity:.2,playfulness:.2}});

test('recreational hops need energy, motivation and calm; real target remains possible',()=>{
  const {pet}=scene(),jump=action('jump');
  pet.jumpTargets=()=>[];
  Object.assign(pet.needs,{energy:.8,boredom:.9,curiosity:.5});
  assert.equal(jump.can(pet),false);
  pet.persona.playfulness=.9;
  assert.equal(jump.can(pet),true);
  pet.needs.energy=.2;assert.equal(jump.can(pet),false);
  pet.needs.energy=.8;pet.brain.stress=.7;assert.equal(jump.can(pet),false);
  pet.brain.stress=0;pet.brain.hunger=.9;assert.equal(jump.can(pet),false);
  pet.brain.hunger=.2;pet.persona.playfulness=.2;
  pet.jumpTargets=()=>[{shelf:{src:'win:1'}}];
  assert.equal(jump.can(pet),true);
  assert.ok(jump.cooldown>=45);
});

test('a hungry night sleeper autonomously eats and returns to sleep without user input',()=>{
  const {pet,world}=scene();
  pet.brain.hunger=.779;
  const trust=pet.brain.trust;
  let eaten=false,reslept=false,max=0;
  for(let i=0;i<180/DT;i++){
    pet.step(DT,{world,hour:2,idleSec:3600});
    max=Math.max(max,pet.brain.hunger);
    if(pet.state==='eat')eaten=true;
    if(eaten&&pet.asleep){reslept=true;break;}
  }
  assert.ok(eaten);assert.ok(reslept);
  assert.ok(max<.9);
  assert.ok(pet.brain.hunger<.25);
  assert.equal(pet.brain.trust,trust);
});

test('overnight residence and deliberate returns do not reinforce the favorite endlessly',()=>{
  const brain=new Brain({version:2,trust:.8,rest:[100,20,10]});
  const shelf={kind:'floor',x1:0,x2:1800};
  const p={state:'sleep',asleep:true,mode:'ground',support:shelf,x:300,script:{name:'nightSleep'}};
  const before=brain.memory.rest.slice();
  for(let i=0;i<3600;i++)brain.tick(p,1);
  assert.deepEqual(brain.memory.rest,before);
  p.state='sit';p.asleep=false;p.script={name:'returnToRest'};
  for(let i=0;i<120;i++)brain.tick(p,1);
  assert.deepEqual(brain.memory.rest,before);
});

test('independent rest can replace an old preference without unbounded single-bout learning',()=>{
  const brain=new Brain({version:2,trust:.8,rest:[200,0,0]});
  const shelf={kind:'floor',x1:0,x2:1800};
  const p={state:'sit',asleep:false,mode:'ground',support:shelf,x:1500,script:{name:'sit'}};
  for(let i=0;i<3600;i++)brain.tick(p,1);
  assert.ok(brain.memory.rest[2]<=60);
  for(let k=0;k<12;k++){
    p.state='walk';brain.tick(p,5);
    p.state='sit';for(let i=0;i<60;i++)brain.tick(p,1);
  }
  assert.equal(brain.favorite(shelf),1500);
  assert.equal(brain.trust,.8);
});
