import test from 'node:test';
import assert from 'node:assert/strict';
import {layouts,makeScene,DT} from './helpers.js';
import {ACTIONS,hold,nap,selfPlay} from '../src/behavior/actions.js';
import {expression} from '../src/behavior/expression.js';

const scene=()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:73,personality:{
    shyness:.3,laziness:.3,curiosity:.8,playfulness:.8}});
  pet.x=700;pet.standOn(world.floors()[0]);
  pet.needs.energy=.9;pet.brain.hunger=.1;
  return {pet,world};
};
const tick=(p,w,extra={})=>p.step(DT,{world:w,hour:12,idleSec:60,...extra});
test('mood follows sustained emotion rather than one frame and never persists to disk',()=>{
  const {pet:p}=scene();
  p.brain.joy=.9;
  p.brain.updateMood(DT);
  assert.equal(p.brain.mood,'neutral');
  for(let i=0;i<20/DT;i++)p.brain.updateMood(DT);
  assert.equal(p.brain.mood,'cheerful');
  p.brain.joy=.5;
  p.brain.updateMood(DT);
  assert.equal(p.brain.mood,'cheerful');
  for(let i=0;i<60/DT;i++)p.brain.updateMood(DT);
  assert.equal(p.brain.mood,'neutral');
  p.brain.stress=.8;
  for(let i=0;i<20/DT;i++)p.brain.updateMood(DT);
  assert.equal(p.brain.mood,'cautious');
  assert.ok(p.brain.moodBias('groom')>0);
  assert.ok(p.brain.moodBias('zoomies')<0);
  assert.equal(p.brain.moodBias('eat'),0);
  assert.equal(p.brain.moodBias('nap'),0);
  assert.equal(p.memorySnapshot().mood,undefined);
});

test('dawn ritual eats when hungry then chooses a suitable learned activity',()=>{
  const {pet:p,world:w}=scene();
  p.brain.hunger=.4;
  for(let i=0;i<25/DT;i++)tick(p,w,{hour:2,idleSec:3600});
  assert.ok(p.asleep);
  for(let i=0;i<30;i++)p.habits.learn('wander',1);
  const phases=new Set();
  for(let i=0;i<45/DT;i++){
    tick(p,w,{hour:7,idleSec:3600});
    if(p.script?.name!=='nightSleep')break;
    phases.add(p.intentPhase);
  }
  assert.ok(phases.has('morningMeal'));
  assert.ok(phases.has('morningSurvey'));
  assert.ok(phases.has('morningWalk'));
  assert.ok(p.brain.hunger<.25);
});

test('morning ritual is cancelled by a physical grab without resuming the old goal',()=>{
  const {pet:p,world:w}=scene();
  p.start('nightSleep',nap(p,0,{untilUserBack:true}),30);
  for(let i=0;i<25/DT;i++)tick(p,w,{hour:2,idleSec:3600});
  for(let i=0;i<20/DT;i++){
    tick(p,w,{hour:7,idleSec:3600});
    if(p.intentPhase==='morningSurvey')break;
  }
  assert.equal(p.intentPhase,'morningSurvey');
  tick(p,w,{grab:{x:p.x,y:p.y-20}});
  assert.equal(p.state,'dragged');assert.equal(p.intentPhase,null);
  assert.equal(p.dailyCue,null);
});

test('cheerful play ends with spontaneous delight but cannot repeat on every play',()=>{
  const {pet:p,world:w}=scene();
  p.brain.joy=.95;
  for(let i=0;i<20/DT;i++)p.brain.updateMood(DT);
  for(let attempt=0;attempt<2;attempt++){
    p.start('play-test',selfPlay(p),0);
    let delight=false;
    for(let i=0;i<20/DT;i++){
      tick(p,w);
      if(p.script?.name!=='play-test')break;
      if(expression(p)==='daily_delight')delight=true;
    }
    assert.equal(delight,attempt===0);
  }
});

test('cautious mood extends a seated pause without changing sleep or hunger bias',()=>{
  const {pet:p}=scene();
  const a=ACTIONS.find(x=>x.name==='sit');
  p.brain.stress=.8;
  for(let i=0;i<20/DT;i++)p.brain.updateMood(DT);
  assert.equal(p.brain.mood,'cautious');
  assert.ok(a.score(p,p.context({hour:12}))+p.brain.moodBias('sit')>a.score(p,p.context({hour:12})));
  assert.ok(p.brain.moodBias('sit')<=.16);
  const {pet:q}=scene();
  for(const x of [p,q]){x.dt=DT;x.ctx=x.context({hour:12});}
  const duration=x=>{
    const g=a.run(x);let n=0;
    while(!g.next().done)n++;
    return n*DT;
  };
  assert.ok(Math.abs(duration(p)-duration(q)-8)<2*DT);
  assert.equal(p.brain.moodBias('eat'),0);
  assert.equal(p.brain.moodBias('nap'),0);
});

test('learned play preference changes the same dawn ritual rather than forcing unsuitable activity',()=>{
  const run=(learn,energy)=>{
    const {pet:p,world:w}=scene();
    p.start('nightSleep',nap(p,0,{untilUserBack:true}),30);
    for(let i=0;i<25/DT;i++)tick(p,w,{hour:2,idleSec:3600});
    for(let i=0;i<30&&learn;i++)p.habits.learn('play',1);
    p.needs.energy=energy;
    for(let i=0;i<25/DT;i++){
      tick(p,w,{hour:7,idleSec:3600});
      if(['morningWalk','morningPlay','morningGroom'].includes(p.intentPhase))return p.intentPhase;
      if(p.script?.name!=='nightSleep')break;
    }
    return null;
  };
  assert.equal(run(false,.9),'morningWalk');
  assert.equal(run(true,.9),'morningPlay');
  assert.notEqual(run(true,.5),'morningPlay');
});
