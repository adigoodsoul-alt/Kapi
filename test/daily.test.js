import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {dailyDir,dailyAnimations} from '../tools/daily-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {expression} from '../src/behavior/expression.js';
import {ACTIONS,meal,selfPlay,nap,stroked} from '../src/behavior/actions.js';
import {layouts,makeScene,DT} from './helpers.js';
import {Brain} from '../src/behavior/brain.js';

const scene=()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:9});
  pet.x=700;pet.standOn(world.floors()[0]);
  return {pet,world};
};
const tick=(pet,world,extra={})=>pet.step(DT,{world,hour:12,...extra});

test('62 daily frames use the approved fur palette and two greens only for food',()=>{
  let count=0;
  for(const [name,a] of Object.entries(dailyAnimations)){
    const p=PNG.sync.read(fs.readFileSync(path.join(dailyDir,name+'.png')));
    assert.equal(p.width,64*a.frames);assert.equal(p.height,64);
    const colors=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
    if(name==='eat'||name.startsWith('daily_eat_')){colors.add('477a49ff');colors.add('a2ba72ff');}
    const distinct=new Set();
    for(let f=0;f<a.frames;f++,count++){
      const b=new PNG({width:64,height:64});PNG.bitblt(p,b,f*64,0,64,64,0,0);
      let bottom=-1,n=0;
      for(let j=0;j<b.data.length;j+=4){
        const c=b.data.subarray(j,j+4).toString('hex');
        assert.ok(colors.has(c),name+' '+c);
        if(b.data[j+3]){bottom=Math.floor(j/4/64);n++;assert.ok(j/4%64>0&&j/4%64<63);}
      }
      assert.equal(bottom,63,name);assert.ok(n>300,name);
      distinct.add(b.data.toString('base64'));
    }
    assert.ok(distinct.size>=3,name);
  }
  assert.equal(count,62);
});

test('isolated pack loads daily assets without changing legacy files',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-daily-'));
  try{
    const dir=buildMasterPreview(path.join(tmp,'sprites'));
    const set=loadSprites(dir,STATES),old=loadSprites(path.resolve('sprites'),STATES);
    assert.deepEqual(set.problems,[]);
    for(const [name,a] of Object.entries(dailyAnimations)){
      assert.equal(set.animations[name].frames,a.frames);
      assert.equal(set.animations[name].frameW,64);
    }
    assert.equal(old.animations.daily_yawn,undefined);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test('hungry pet consumes a meal in monotonic stages and stops satisfied',t=>{
  const {pet,world}=scene();
  pet.brain.hunger=0.85;
  pet.start('meal-test',meal(pet),0);
  const cues=new Set();
  let previous=0;
  for(let i=0;i<15/DT;i++){
    tick(pet,world);
    if(pet.script?.name!=='meal-test')break;
    const hint=expression(pet);
    if(pet.state==='eat'){
      const stage=hint==='daily_eat_last'?2:hint==='daily_eat_small'?1:0;
      assert.ok(stage>=previous);
      previous=stage;cues.add(stage);
    }else if(hint==='daily_satisfied')cues.add('satisfied');
  }
  assert.deepEqual([...cues],[0,1,2,'satisfied']);
  assert.ok(pet.brain.hunger<0.25);
  assert.ok(pet.brain.joy>0.5);
  t.diagnostic('meal stages: '+[...cues].join(' -> '));
});

test('autonomous play includes movement and rest without any cursor, reducing boredom',()=>{
  const {pet,world}=scene();
  pet.needs.energy=0.85;pet.needs.boredom=0.8;
  const action=ACTIONS.find(a=>a.name==='play');
  assert.ok(action.can(pet));
  pet.start('play-test',selfPlay(pet),0);
  const phases=new Set(),x=pet.x;
  for(let i=0;i<15/DT;i++){
    tick(pet,world);
    if(pet.script?.name!=='play-test')break;
    phases.add(pet.intentPhase);
    assert.equal(pet.mode,'ground');assert.ok(world.inBounds(pet.x,pet.y));
  }
  assert.deepEqual([...phases],['playInvite','playMove','playFinish','playContinue','playRest']);
  assert.ok(Math.abs(pet.x-x)>90);
  assert.ok(pet.needs.boredom<0.8);
  pet.brain.hunger=0.9;assert.equal(action.can(pet),false);
  pet.brain.hunger=0.1;pet.brain.stress=0.7;assert.equal(action.can(pet),false);
});

test('long rest links fatigue yawn and recovered stretch, not on a brief nap',()=>{
  for(const duration of [5,35]){
    const {pet,world}=scene();pet.needs.energy=0.38;
    pet.start('nap-test',nap(pet,duration),0);
    const hints=new Set();
    for(let i=0;i<(duration+12)/DT;i++){
      tick(pet,world);
      if(pet.script?.name!=='nap-test')break;
      hints.add(expression(pet));
    }
    assert.ok(hints.has('daily_yawn'));
    assert.equal(hints.has('motion_stretch'),duration===35);
  }
});

test('same stroking script responds differently to trust; grab clears all daily cues',()=>{
  for(const [trust,expected] of [[0.1,'daily_wary'],[0.5,'affection'],[0.9,'daily_delight']]){
    const {pet,world}=scene();pet.brain=new Brain({version:1,trust,rest:[0,0,0]});
    pet.start('stroked',stroked(pet),35);tick(pet,world);
    assert.equal(expression(pet),expected);
    tick(pet,world,{grab:{x:pet.x,y:pet.y-20}});
    assert.equal(pet.state,'dragged');assert.equal(pet.dailyCue,null);
    assert.equal(expression(pet),null);
  }
});

test('bored playful pet can choose independent play through ordinary Utility AI',t=>{
  let chosen=0, finished=0;
  for(let seed=1;seed<=20;seed++){
    const {pet,world}=makeScene(layouts(1)[0],{seed,personality:{
      shyness:0.2,laziness:0.55,curiosity:0.1,playfulness:0.95
    }});
    pet.x=700;pet.standOn(world.floors()[0]);
    Object.assign(pet.needs,{energy:0.8,boredom:1,curiosity:0,social:0});
    pet.brain.hunger=0.1;
    tick(pet,world);
    if(pet.script?.name!=='play')continue;
    chosen++;
    for(let i=0;i<15/DT;i++){
      tick(pet,world);
      if(pet.intentPhase==='playRest'){finished++;break;}
      if(pet.script?.name!=='play')break;
    }
  }
  t.diagnostic('20 independent choices: play='+chosen+', completed='+finished);
  assert.ok(chosen>=3);assert.equal(finished,chosen);
});

test('curious explorer sniffs after reaching a window, and physical interruption cancels the cue',()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:9,
    windows:[{id:1,x:500,y:680,w:440,h:220}],
    personality:{shyness:0.2,laziness:0.3,curiosity:0.9,playfulness:0.4}});
  pet.x=700;pet.standOn(world.floors()[0]);
  const action=ACTIONS.find(a=>a.name==='explore');
  pet.ctx=pet.context({world,hour:12});
  assert.ok(action.can(pet));
  pet.start('explore',action.run(pet),0);
  for(let i=0;i<30/DT;i++){
    tick(pet,world);
    if(expression(pet)==='daily_sniff')break;
  }
  assert.equal(pet.support.src,'win:1');
  assert.equal(expression(pet),'daily_sniff');
  tick(pet,world,{grab:{x:pet.x,y:pet.y-20}});
  assert.equal(pet.state,'dragged');assert.equal(pet.dailyCue,null);
});
