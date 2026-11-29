import test from 'node:test';
import assert from 'node:assert/strict';
import {ACTIONS,hold,butterflyTrip,companionship} from '../src/behavior/actions.js';
import {encounterProp,drawProp} from '../src/render/props.js';
import {Renderer} from '../src/render/renderer.js';
import {layouts,makeScene,DT} from './helpers.js';

const scene=()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:9,personality:{
    shyness:.15,laziness:.5,curiosity:.95,playfulness:.5}});
  pet.x=700;pet.standOn(world.floors()[0]);
  Object.assign(pet.needs,{energy:.55,curiosity:.95,boredom:.2,social:.8});
  pet.brain.hunger=.2;pet.brain.memory.trust=.9;
  return {pet,world};
};
const tick=(p,w,extra={})=>p.step(DT,{world:w,hour:12,idleSec:60,...extra});
function setup(){
  const {pet,world}=scene();
  pet.start('idle',hold(pet,'idle',30,{look:false}),0);
  tick(pet,world);pet.encounters.next=0;tick(pet,world);
  assert.ok(pet.encounters.object);
  return {pet,world};
}

test('butterfly is independently positioned and expires without being chased',()=>{
  const {pet,world}=setup(),o=pet.encounters.object;
  const pos=encounterProp(pet);
  pet.x+=25;pet.facing=-1;
  assert.deepEqual(encounterProp(pet),pos);
  assert.equal(o.x,pet.encounters.object.x);
  pet.time=o.until;tick(pet,world);
  assert.equal(pet.encounters.object,null);
  assert.equal(encounterProp(pet),null);
  assert.ok(pet.encounters.next>pet.time);
});

test('complete butterfly trip approaches, watches, returns to learned rest and learns once',()=>{
  const {pet,world}=setup(),o=pet.encounters.object;
  pet.brain.memory.rest=[0,80,0];
  const home=pet.brain.favorite(pet.support);
  const action=ACTIONS.find(a=>a.name==='butterflyTrip');
  assert.ok(action.can(pet,pet.ctx));
  pet.start(action.name,butterflyTrip(pet),0,action);
  const phases=new Set(),before=pet.needs.curiosity;
  let atWatch=null,atRest=null;
  for(let i=0;i<30/DT;i++){
    tick(pet,world);
    if(pet.script?.name!==action.name)break;
    phases.add(pet.intentPhase);
    assert.equal(pet.mode,'ground');assert.ok(world.inBounds(pet.x,pet.y));
    if(pet.intentPhase==='watchButterfly')atWatch=pet.x;
    if(pet.intentPhase==='tripRest')atRest=pet.x;
  }
  assert.deepEqual([...phases],['spotButterfly','approachButterfly','watchButterfly','returnFromTrip','tripRest']);
  assert.ok(Math.abs(atWatch-o.x)>=65&&Math.abs(atWatch-o.x)<=100);
  assert.ok(Math.abs(atRest-home)<2);
  assert.equal(pet.habits.rewards.butterfly.count,1);
  assert.ok(pet.needs.curiosity<before);assert.equal(pet.encounters.object,null);
});

test('physical interruption and quiet abort trip and do not teach an unfinished encounter',()=>{
  for(const kind of ['grab','quiet','expired']){
    const {pet,world}=setup(),o=pet.encounters.object;
    pet.start('butterflyTrip',butterflyTrip(pet),0);
    for(let i=0;i<600;i++){
      tick(pet,world);if(pet.intentPhase==='watchButterfly')break;
    }
    assert.equal(pet.intentPhase,'watchButterfly');
    if(kind==='expired')o.until=pet.time;
    tick(pet,world,kind==='grab'?{grab:{x:pet.x,y:pet.y-20}}:kind==='quiet'?{quiet:true}:{});
    assert.equal(pet.encounters.object,null);
    assert.notEqual(pet.script?.name,'butterflyTrip');
    assert.equal(pet.habits.rewards.butterfly,undefined);
  }
});

test('ordinary Utility AI can select the independent encounter',()=>{
  const {pet,world}=setup();
  pet.endScript();
  const choice=pet.bestAction(pet.ctx);
  assert.equal(choice.action.name,'butterflyTrip');
  tick(pet,world);
  assert.equal(pet.script.name,'butterflyTrip');
});

test('companionship approaches once and leaves when user starts typing, without gaining trust',()=>{
  const {pet,world}=scene();
  const cursor={x:1050,y:pet.y-50,vx:0,vy:0};
  const input={cursor,idleSec:3};
  pet.cursorInterest=2;
  const action=ACTIONS.find(a=>a.name==='companionship');
  const c=pet.context(input);
  assert.ok(action.can(pet,c));
  assert.ok(!action.can(pet,{...c,typing:{kind:'caret'}}));
  assert.ok(!action.can(pet,{...c,quiet:true}));
  pet.start(action.name,companionship(pet),0,action);
  const trust=pet.brain.trust;
  for(let i=0;i<8/DT;i++){
    tick(pet,world,input);if(pet.intentPhase==='quietCompany')break;
  }
  assert.equal(pet.intentPhase,'quietCompany');
  assert.ok(Math.abs(pet.x-cursor.x)>=pet.body.w-1);
  tick(pet,world,{...input,typing:{kind:'caret',x:1200,y:600}});
  assert.notEqual(pet.script?.name,action.name);
  assert.ok(pet.cooldowns.companionship>=pet.time+179);
  assert.equal(pet.brain.trust,trust);
});

test('world-space prop respects overlay origin, facing and body-only hitbox',()=>{
  const {pet}=setup(),prop=encounterProp(pet);
  const ctx={save(){},restore(){},translate(){},scale(){},drawImage(){},fillRect(){},clearRect(){}};
  const origin={x:100,y:200};
  const a=drawProp(ctx,prop,0,0,1,2,origin),b=drawProp(ctx,prop,500,500,-1,2,origin);
  assert.deepEqual(a,b);assert.equal(a.y,prop.worldY-origin.y);
  const renderer=new Renderer({getContext:()=>ctx});
  renderer.origin=origin;
  const view={anim:{name:'idle',frameW:64,frameH:64},frame:0};
  const bank={image:()=>({}),box:()=>({x:10,y:30,w:40,h:34})};
  const plain=renderer.drawPet(view,pet.x,pet.y,1,2,bank);
  assert.deepEqual(renderer.drawPet(view,pet.x,pet.y,1,2,bank,null,prop),plain);
  assert.ok(renderer.dirty.x<=a.x&&renderer.dirty.x+renderer.dirty.w>=a.x+a.w);
});
