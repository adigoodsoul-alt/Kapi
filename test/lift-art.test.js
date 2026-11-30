import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readLiftFrames} from '../tools/lift-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {readSheet} from '../tools/polish-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {Animator} from '../src/render/animator.js';
import {makeScene,layouts,DT} from './helpers.js';
import {PointerGesture} from '../src/overlay/pointer-gesture.js';
import {hold} from '../src/behavior/actions.js';

test('imported lift frames have opaque connected bodies, no glow and a common palette',()=>{
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  const raw=readLiftFrames();
  assert.equal(raw.length,9);
  for(const p of raw){
    const points=new Set();
    for(let i=0;i<4096;i++){
      assert.ok(palette.has(p.data.subarray(i*4,i*4+4).toString('hex')));
      if(p.data[i*4+3]){
        points.add(i);
        assert.ok(i%64>0&&i%64<63&&Math.floor(i/64)>0);
      }
    }
    assert.ok(points.size>600);
    const stack=[points.values().next().value];points.delete(stack[0]);
    for(let i=0;i<stack.length;i++){
      const n=stack[i],x=n%64,y=n>>6;
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)continue;
        const k=n+dy*64+dx;if(points.delete(k))stack.push(k);
      }
    }
    assert.equal(points.size,0);
  }
});
test('lift plays once then holds with a stable suspended head height and preserves all other artwork',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-lift-'));
  try{
    const old=buildMasterPreview(path.join(root,'old'),{final4:true});
    const dir=buildMasterPreview(path.join(root,'new'),{lift:true});
    const set=loadSprites(dir,STATES),manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));
    assert.deepEqual(set.problems,[]);
    const read=n=>readSheet(dir,n,manifest),raw=readLiftFrames(),up=read('dragged'),suspended=read('dragged_hold');
    assert.equal(up.length,7);assert.equal(suspended.length,4);
    assert.deepEqual(up[0].data,read('rest_breathe')[0].data);
    for(let i=1;i<7;i++)assert.deepEqual(up[i].data,raw[i].data);
    assert.deepEqual(up.at(-1).data,suspended[0].data);
    const top=p=>{for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(p.data[(y*64+x)*4+3])return y;};
    assert.ok(suspended.every(p=>top(p)===23));
    for(const n of fs.readdirSync(old).filter(n=>n.endsWith('.png')&&n!=='dragged.png'))
      assert.deepEqual(fs.readFileSync(path.join(old,n)),fs.readFileSync(path.join(dir,n)),n);
    const a=new Animator(()=>0);a.apply(set);
    assert.equal(a.update('dragged',1,0).frame,0);
    assert.equal(a.update('dragged',1,.5).anim.name,'dragged_hold');
    for(let i=0;i<10;i++)assert.equal(a.update('dragged',1,1).anim.name,'dragged_hold');
    assert.equal(a.update('fall',2,0).anim.name,'fall');
    assert.equal(a.update('dragged',3,0).anim.name,'dragged');
    assert.equal(a.current().frame,0);
    const {world,pet}=makeScene(layouts(1)[0],{seed:7});
    pet.x=700;pet.standOn(world.floors()[0]);
    pet.start('idle',hold(pet,'idle',60,{look:false}),0);pet.setState('idle');
    const g=new PointerGesture(),start={x:pet.x-10,y:pet.y-25},x=pet.x,y=pet.y;
    g.begin(start,0,pet);
    const next={x:start.x+120,y:start.y-160},grab=g.update(next,40);
    for(let i=0;i<120;i++){
      pet.step(DT,{world,hour:12,pointerDown:true,cursor:next,grab});
      a.update(pet.state,pet.stateSerial,DT);
    }
    assert.equal(pet.mode,'held');assert.equal(pet.x,x+120);assert.equal(pet.y,y-160);
    assert.equal(a.current().anim.name,'dragged_hold');
    g.release(next,2040);pet.step(DT,{world,hour:12,cursor:next});
    assert.equal(pet.mode,'air');
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
