import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {PNG} from 'pngjs';
import {propHint,previewProp,livingHint,drawProp} from '../src/render/props.js';
import {Renderer} from '../src/render/renderer.js';
import {hold} from '../src/behavior/actions.js';
import {layouts,makeScene,DT} from './helpers.js';
import {buildMasterPreview,masterDir,spec} from '../tools/master-art.js';
import {writeLivingChew} from '../tools/daily-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';

const view=name=>({anim:{name,frameW:64,frameH:64,file:name+'.png'},frame:0});
const scene=()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:9,personality:{
    shyness:.2,laziness:.9,curiosity:.9,playfulness:.8}});
  pet.x=700;pet.standOn(world.floors()[0]);pet.needs.energy=.9;
  pet.brain.hunger=.1;pet.brain.stress=.2;
  return {pet,world};
};
const tick=(pet,world,more={})=>pet.step(DT,{world,hour:12,...more});
function startRest(pet,world,state){
  pet.start(state,hold(pet,state,30,{look:false}),0);
  for(let i=0;i<80;i++)tick(pet,world);
}
test('body-only chew sheet is reproducible and contains no food palette',()=>{
  const file=path.join(masterDir,'living','living_chew.png');
  const p=PNG.sync.read(fs.readFileSync(file));
  assert.equal(p.width,512);assert.equal(p.height,64);
  const colors=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  const frames=new Set();
  for(let i=0;i<8;i++){
    const f=new PNG({width:64,height:64});PNG.bitblt(p,f,i*64,0,64,64,0,0);
    for(let j=0;j<f.data.length;j+=4)assert.ok(colors.has(f.data.subarray(j,j+4).toString('hex')));
    frames.add(f.data.toString('base64'));
  }
  assert.ok(frames.size>=4);
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-chew-'));
  try{
    const copy=path.join(tmp,'chew.png');writeLivingChew(copy);
    assert.deepEqual(fs.readFileSync(copy),fs.readFileSync(file));
    const set=loadSprites(buildMasterPreview(path.join(tmp,'sprites')),STATES);
    assert.deepEqual(set.problems,[]);
    for(const n of ['living_chew','living_bath','living_butterfly','living_mandarin'])assert.ok(set.animations[n]);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('food layers shrink without resetting body track; missing new art falls back',()=>{
  const p={state:'eat',mode:'ground'};
  const v=view('living_chew');
  const sizes=[null,'mealSmall','mealLast'].map(cue=>{
    p.dailyCue=cue;const prop=propHint(p,v);
    assert.equal(prop.y+prop.rows.length,0);
    return prop.rows.join('').replace(/\./g,'').length;
  });
  assert.ok(sizes[0]>sizes[1]&&sizes[1]>sizes[2]);
  const bank={set:{animations:{living_chew:v.anim}},image:a=>a};
  assert.equal(livingHint(p,'daily_eat_small',bank),'living_chew');
  bank.image=()=>null;
  assert.equal(livingHint(p,'daily_eat_small',bank),'daily_eat_small');
  assert.equal(propHint(p,view('eat')),null);
  assert.equal(propHint(p,v,true),null);
  p.mode='air';assert.equal(propHint(p,v),null);
});
test('independent prop is mirrored and cleared but never enlarges body hit box',()=>{
  const calls=[];
  const ctx={save(){},restore(){},translate(){},scale(){},drawImage(){},
    fillRect(...a){calls.push(a)},clearRect(...a){calls.push(['clear',...a])}};
  const r=new Renderer({getContext:()=>ctx});
  const bank={image:()=>({}),box:()=>({x:15,y:32,w:35,h:32})};
  const p={mode:'ground',time:.8,rare:{active:{name:'butterfly',started:0}}};
  const v=view('living_butterfly'),prop=propHint(p,v);
  const plain=r.drawPet(v,100,150,1,2,bank);
  const withProp=r.drawPet(v,100,150,1,2,bank,prop);
  assert.deepEqual(withProp,plain);
  assert.ok(r.dirty.x+r.dirty.w>164);
  const dirty={...r.dirty};r.clear();
  assert.deepEqual(calls.at(-1),['clear',dirty.x-2,dirty.y-2,dirty.w+4,dirty.h+4]);
  const a=drawProp(ctx,prop,100,150,1,2),b=drawProp(ctx,prop,100,150,-1,2);
  assert.equal(a.x+b.x+b.w,200);
});
test('preview shows all four composite scenes and moving butterfly frames',()=>{
  for(const name of ['living_chew','living_bath','living_butterfly','living_mandarin'])
    assert.ok(previewProp(view(name),.4));
  assert.equal(previewProp(view('idle'),1),null);
  assert.notEqual(previewProp(view('living_butterfly'),0).key,previewProp(view('living_butterfly'),.4).key);
  assert.notEqual(previewProp(view('living_chew'),0).key,previewProp(view('living_chew'),5).key);
});
test('curious pet watches a butterfly on a safe floor; interruption cancels it',()=>{
  const {pet,world}=scene();
  startRest(pet,world,'idle');
  pet.needs.curiosity=.8;pet.rare.cooldowns.sneeze=Infinity;pet.rare.next=0;
  tick(pet,world);assert.equal(pet.rare.cue,'rare_butterfly');
  const before=pet.needs.curiosity,x=pet.x,facing=pet.facing;
  for(let i=0;i<60;i++)tick(pet,world);
  assert.ok(pet.needs.curiosity<before);assert.equal(pet.x,x);assert.equal(pet.facing,facing);
  tick(pet,world,{grab:{x:pet.x,y:pet.y-20}});
  assert.equal(pet.rare.cue,null);assert.equal(pet.state,'dragged');
});
test('bath reduces stress relative to normal rest; no bath at screen edge or in quiet mode',()=>{
  const a=scene(),b=scene();
  for(const {pet,world} of [a,b])startRest(pet,world,'sit');
  a.pet.rare.cooldowns.scratch=Infinity;a.pet.rare.cooldowns.mandarin=Infinity;
  a.pet.rare.next=0;
  const x=a.pet.x;
  a.pet.x=a.pet.support.x1+5;
  tick(a.pet,a.world);assert.equal(a.pet.rare.cue,null);
  a.pet.x=x;
  tick(a.pet,a.world,{quiet:true});assert.equal(a.pet.rare.cue,null);
  tick(a.pet,a.world);assert.equal(a.pet.rare.cue,'rare_bath');
  for(let i=0;i<60;i++){tick(a.pet,a.world);tick(b.pet,b.world);}
  assert.ok(a.pet.brain.stress<b.pet.brain.stress-.01);
  assert.equal(a.pet.x,x);assert.equal(a.pet.state,'sit');
  tick(a.pet,a.world,{quiet:true});assert.equal(a.pet.rare.cue,null);
});
