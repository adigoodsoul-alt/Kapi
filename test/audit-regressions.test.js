import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {MemoryStore} from '../src/behavior/memory-store.js';
import {normalizeMemory} from '../src/behavior/brain.js';
import {ACTIONS,hold} from '../src/behavior/actions.js';
import {layouts,makeScene,DT} from './helpers.js';

test('a stale v2 writer cannot overwrite a newer or externally replaced profile',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-audit-'));
  try{
    const file=path.join(dir,'memory.json');
    const a=new MemoryStore(file,()=>{});a.load();
    assert.ok(a.save(normalizeMemory({version:2,trust:.7})));
    const b=new MemoryStore(file,()=>{});const stale=b.load();
    assert.ok(a.save(normalizeMemory({version:2,trust:.9})));
    assert.equal(b.save({...stale,trust:.8}),false);
    assert.equal(JSON.parse(fs.readFileSync(file)).trust,.9);
    fs.writeFileSync(file,JSON.stringify({version:99,opaque:'keep'}));
    assert.equal(a.save(normalizeMemory({version:2,trust:.9})),false);
    assert.equal(JSON.parse(fs.readFileSync(file)).version,99);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('quiet mode ends already running social intentions on the first grounded step',()=>{
  for(const name of ['greet','pester','approachCursor','watchCursor','companionship']){
    const {pet,world}=makeScene(layouts(1)[0],{seed:9});
    pet.start(name,hold(pet,'sit',30,{look:false}),0,ACTIONS.find(a=>a.name===name)??null);
    pet.step(DT,{world,hour:12,quiet:true});
    assert.notEqual(pet.script?.name,name);
  }
});

test('aborted exploration is not recorded as successful learning',()=>{
  const {pet,world}=makeScene(layouts(1)[0],{seed:9});
  const action=ACTIONS.find(a=>a.name==='explore');
  // The chosen goal can disappear before its first generator step.
  pet.pickClimb=()=>null;
  pet.expedition=()=>null;
  pet.start('explore',action.run(pet),0,action);
  pet.step(DT,{world,hour:12});
  assert.notEqual(pet.script?.name,'explore');
  assert.equal(pet.habits.rewards.explore,undefined);
});
