import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {normalizeMemory} from '../src/behavior/brain.js';
import {MemoryStore} from '../src/behavior/memory-store.js';
import {Habits} from '../src/behavior/habits.js';
import {Pet} from '../src/behavior/pet.js';
import {RareEvents} from '../src/behavior/rare.js';
import {layouts,makeScene,DT} from './helpers.js';
import {ACTIONS,hold} from '../src/behavior/actions.js';

function withFile(fn){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-memory2-'));
  try{fn(path.join(dir,'brain-memory.json'));}
  finally{fs.rmSync(dir,{recursive:true,force:true});}
}
const old={version:1,trust:.83,rest:[80,20,45]};
test('v1 migration preserves original bytes and trust; backup never changes on later saves',()=>withFile(file=>{
  const source=JSON.stringify(old,null,2)+'\n';
  fs.writeFileSync(file,source);
  const store=new MemoryStore(file,()=>{});
  const data=store.load();
  assert.equal(data.version,2);assert.equal(data.trust,.83);assert.deepEqual(data.rest,old.rest);
  assert.equal(fs.readFileSync(file,'utf8'),source);
  assert.ok(!fs.existsSync(file+'.v1.bak'));
  assert.equal(store.save(data),true);
  assert.equal(fs.readFileSync(file+'.v1.bak','utf8'),source);
  assert.equal(store.save({...data,trust:.88}),true);
  assert.equal(fs.readFileSync(file+'.v1.bak','utf8'),source);
  assert.equal(new MemoryStore(file).load().trust,.88);
}));
test('migration refuses conflicting backup or external edit; original stays intact',()=>withFile(file=>{
  const source=JSON.stringify(old);
  fs.writeFileSync(file,source);
  const store=new MemoryStore(file,()=>{});const data=store.load();
  fs.writeFileSync(file+'.v1.bak','different');
  assert.equal(store.save(data),false);
  assert.equal(fs.readFileSync(file,'utf8'),source);
  assert.equal(fs.readFileSync(file+'.v1.bak','utf8'),'different');
  fs.writeFileSync(file+'.v1.bak',source);
  fs.writeFileSync(file,JSON.stringify({...old,trust:.9}));
  assert.equal(store.save(data),false);
  assert.equal(JSON.parse(fs.readFileSync(file)).trust,.9);
}));
test('v2 allowlist clamps all aggregates and discards identifiers, text, history and unknown activities',()=>{
  const data=normalizeMemory({version:2,trust:2,rest:[-1,9000,NaN],history:[123],habits:{
    bins:[{total:999,active:999,window:'private'},{total:20,active:-1},{total:NaN,active:8}],
    rewards:{play:{count:100,mean:5,text:'private'},bath:{count:8,mean:-2},unknown:{count:10,mean:1}},
    coordinates:[1,2]}});
  assert.deepEqual(Object.keys(data).sort(),['habits','rest','trust','version']);
  assert.equal(data.trust,1);assert.deepEqual(data.rest,[0,3600,0]);
  assert.equal(data.habits.bins.length,6);
  assert.deepEqual(data.habits.bins.slice(0,3),[{total:121,active:121},{total:20,active:0},{total:0,active:0}]);
  assert.deepEqual(data.habits.rewards,{play:{count:30,mean:1},bath:{count:8,mean:-1}});
});
test('learned routine and completed action survive disk round trip and Pet reconstruction',()=>withFile(file=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:4});
  const action=ACTIONS.find(a=>a.name==='play');
  for(let i=0;i<6;i++){
    pet.needs.boredom=.8;
    pet.start('play',hold(pet,'play',2,{look:false}),0,action);
    for(let j=0;j<125;j++)pet.step(DT,{world,hour:12});
  }
  for(let i=0;i<20;i++){
    pet.habits.observe({hour:8,idleSec:5},30);
    pet.habits.observe({hour:12,idleSec:600},30);
  }
  pet.habits.learn('bath',.8);
  const store=new MemoryStore(file);store.load();assert.ok(store.save(pet.memorySnapshot()));
  const restored=new Pet({seed:4,personality:pet.persona,memory:new MemoryStore(file).load()});
  assert.deepEqual(restored.memorySnapshot(),pet.memorySnapshot());
  assert.ok(restored.habits.bias('play')>0);
  assert.ok(restored.habits.alertAdjustment(8)>0);
  assert.equal(restored.brain.stress,0);
  assert.equal(restored.rare.active,null);
}));
test('stale preferences lose confidence only during non-quiet simulation; new experience reverses them',()=>{
  const h=new Habits({rewards:{play:{count:5,mean:1}}});
  const before=h.snapshot();
  for(let i=0;i<40;i++)h.observe({hour:12,idleSec:600,quiet:true},30);
  assert.deepEqual(h.snapshot(),before);
  for(let i=0;i<40;i++)h.observe({hour:12,idleSec:600},30);
  assert.equal(h.bias('play'),0);
  for(let i=0;i<20;i++)h.learn('play',-1);
  assert.ok(h.bias('play')<0);
  assert.ok(h.rewards.play.count<=30);
});
test('learned object preference changes seeded selection without bypassing eligibility or cooldown',()=>{
  function count(mean){
    let selected=0;
    for(let seed=1;seed<=500;seed++){
      const r=new RareEvents(seed);r.next=0;
      const habits=new Habits({rewards:{butterfly:{count:30,mean}}});
      const p={ctx:{},mode:'ground',state:'idle',stateTime:2,stateSerial:1,brain:{stress:0,joy:.8,hunger:.2},
        needs:{energy:.8,curiosity:.9},persona:{curiosity:.9},script:{name:'idle'},safeRest:()=>true,
        time:100,x:700,body:{w:180},support:{kind:'floor',x1:0,x2:1900,src:'floor'},habits};
      r.tick(p);
      if(r.cue==='rare_butterfly')selected++;
      r.active=null;r.next=0;r.cooldowns.butterfly=200;
      r.cooldowns.sneeze=0;r.tick(p);assert.notEqual(r.cue,'rare_butterfly');
      r.active=null;r.next=0;r.cooldowns.butterfly=0;p.ctx.quiet=true;r.tick(p);assert.equal(r.cue,null);
    }
    return selected;
  }
  assert.ok(count(1)>count(-1)+40);
});
test('only completed object encounters teach preferences',()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:4});
  pet.persona.curiosity=.95;pet.x=700;pet.standOn(world.floors()[0]);
  pet.needs.energy=.9;pet.needs.curiosity=.9;
  pet.start('idle',hold(pet,'idle',30,{look:false}),0);
  for(let i=0;i<80;i++)pet.step(DT,{world,hour:12});
  pet.rare.next=0;pet.rare.cooldowns.sneeze=Infinity;
  pet.step(DT,{world,hour:12});assert.equal(pet.rare.cue,'rare_butterfly');
  const until=pet.rare.active.until;
  while(pet.time<=until+DT)pet.step(DT,{world,hour:12});
  assert.equal(pet.habits.rewards.butterfly.count,1);
  assert.ok(pet.habits.rewards.butterfly.mean>0);
  pet.rare.next=0;pet.rare.cooldowns.butterfly=0;
  pet.step(DT,{world,hour:12});assert.equal(pet.rare.cue,'rare_butterfly');
  pet.step(DT,{world,hour:12,quiet:true});
  assert.equal(pet.rare.cue,null);assert.equal(pet.habits.rewards.butterfly.count,1);
});
