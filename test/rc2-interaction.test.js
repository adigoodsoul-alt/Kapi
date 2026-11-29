import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {layouts,makeScene,DT} from './helpers.js';
import {hold,walkTo} from '../src/behavior/actions.js';
import {previewCatalog} from '../src/preview/catalog.js';
import {buildMasterPreview} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';

function scene(){
  const {pet,world}=makeScene(layouts(1)[0],{seed:7});
  pet.x=700;pet.standOn(world.floors()[0]);
  // RC physical dimensions are still inherited from idle_calm (44x26 @2x).
  pet.body.w=88;pet.body.h=52;
  pet.start('watchCursor',hold(pet,'idle',120,{faceCursor:true}),0);
  return {pet,world};
}
function stroke(pet,world,seconds=2){
  const x=pet.x,y=pet.y;
  const facings=new Set(),positions=new Set();
  for(let i=0;i<Math.round(seconds/DT);i++){
    const t=Math.floor(i/2)/30,phase=t%.8;
    const offset=-30+(phase<.4?phase:.8-phase)*150;
    // The top of the new drawn silhouette is higher than the old physics
    // body. Simulate the real render hitbox and a delayed IPC hover signal.
    const b={x:x-54,y:y-82,w:108,h:94};
    pet.step(DT,{world,hour:12,hovered:false,contactBox:b,
      cursor:{x:x+offset,y:y-66,vx:phase<.4?150:-150,vy:0}});
    facings.add(pet.facing);positions.add(pet.x);
  }
  return {facings,positions};
}
test('stroking the actual rendered back locks direction and position even with delayed hover IPC',()=>{
  const {pet,world}=scene();
  pet.setState('idle');pet.facing=1;pet.lookTimer=0;
  const result=stroke(pet,world);
  assert.deepEqual([...result.facings],[1]);
  assert.deepEqual([...result.positions],[700]);
  assert.equal(pet.script.name,'stroked');
  assert.equal(pet.brain.trust,.525);
});
test('a gentle hand stops walking, allows stroking, and real grab still overrides it',()=>{
  const {pet,world}=scene();
  pet.start('wander',walkTo(pet,1000),0);
  pet.setState('walk');
  const result=stroke(pet,world);
  assert.deepEqual([...result.positions],[700]);
  assert.equal(pet.script.name,'stroked');
  pet.step(DT,{world,hour:12,grab:{x:700,y:pet.y-25}});
  assert.equal(pet.state,'dragged');
});
test('stationary contact is bounded, does not earn trust, and quiet clears the hand',()=>{
  const {pet,world}=scene();
  pet.setState('idle');
  const input={world,hour:12,hovered:true,cursor:{x:700,y:pet.y-25,vx:0,vy:0}};
  for(let i=0;i<360;i++)pet.step(DT,input);
  assert.equal(pet.ctx.gentleHand,false);
  assert.equal(pet.brain.trust,.5);
  pet.step(DT,{...input,quiet:true});
  assert.equal(pet.handStarted,null);
  assert.equal(pet.handUntil,-Infinity);
});
test('polished catalog separates retained legacy tracks without removing any custom animation',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-catalog-'));
  try{
    const dir=buildMasterPreview(path.join(root,'sprites'),{polished:true});
    const set=loadSprites(dir,STATES),{current,reserve}=previewCatalog(set);
    assert.equal(current.length,46);assert.equal(reserve.length,13);
    for(const n of ['walk','run','climb','affection','living_chew','motion_land','groom'])
      assert.ok(current.includes(n),n);
    for(const n of ['idle_calm','land_soft','rare_scratch','rare_dream','eat'])
      assert.ok(reserve.includes(n),n);
    assert.equal(new Set([...current,...reserve]).size,Object.keys(set.animations).length);
    assert.deepEqual(previewCatalog({animations:{idle_calm:{},custom:{}}}),{current:['idle_calm','custom'],reserve:[]});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
