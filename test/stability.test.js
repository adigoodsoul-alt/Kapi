import test from 'node:test';
import assert from 'node:assert/strict';
import {RecoveryBudget} from '../src/render/recovery-budget.js';
import {Sensors} from '../src/sense/sensors.js';
import {Pet} from '../src/behavior/pet.js';
import {World} from '../src/world/world.js';
import {layouts,union,DT} from './helpers.js';

test('renderer recovery attempts are bounded in a rolling minute',()=>{
  let t=0;
  const b=new RecoveryBudget({now:()=>t});
  assert.equal(b.take(),true);
  t=1000;assert.equal(b.take(),true);
  t=2000;assert.equal(b.take(),true);
  t=59999;assert.equal(b.take(),false);
  t=60000;assert.equal(b.take(),true);
  assert.equal(b.take(),false);
  t=120000;assert.equal(b.take(),true);
});
test('renderer snapshot replays current geometry and quiet state but not clicks',()=>{
  const s=new Sensors({onUpdate:()=>{}});
  s.cursor={x:100,y:200,vx:0,vy:0};s.buttons=1;s.sentIdle=12;s.sentHour=14;
  s.windows=[{id:2,x:0,y:0,w:400,h:300}];s.iconList=[{x:20,y:20,w:48,h:48}];
  s.typing={kind:'caret',x:10,y:15,h:20};s.fullscreen.active=true;
  const snap=s.snapshot();
  assert.equal(snap.quiet,true);assert.equal(snap.idleSec,12);
  assert.equal(snap.cursor.buttons,1);assert.equal(snap.typing.kind,'caret');
  assert.deepEqual(snap.windows,s.windows);assert.deepEqual(snap.icons,s.iconList);
  assert.equal(Object.hasOwn(snap,'click'),false);
  snap.cursor.x=0;assert.equal(s.cursor.x,100);
});
test('dynamic monitor removal, clipping and body-size changes keep simulation inside available desktop',()=>{
  const all=layouts(24);
  for(let i=0;i<all.length;i++){
    const body={w:180,h:100},world=new World({...body}),pet=new Pet({seed:i+1,body:{...body}});
    const mons=all[i].filter(m=>m.w>=360&&m.h>=300);
    if(!mons.length)continue;
    world.update({monitors:mons,overlay:union(mons)});pet.spawn(world);
    for(let n=0;n<3600;n++){
      if(n%600===0){
        const selected=n%1200===0?mons:[mons.at(-1)];
        const factor=n%1800===0?2:1;
        Object.assign(world.body,{w:body.w*factor,h:body.h*factor});
        Object.assign(pet.body,world.body);
        world.update({monitors:selected,overlay:union(selected)});
      }
      pet.step(DT,{world,hour:12,idleSec:60});
      assert.ok(world.inBounds(pet.x,pet.y,1.5),'layout '+i+' step '+n);
    }
  }
});
