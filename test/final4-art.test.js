import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readStandingTurn,modernFallbacks} from '../tools/final4-art.js';
import {mirrorPose} from '../tools/final3-art.js';
import {readSheet,scalePose} from '../tools/polish-art.js';
import {matchFur} from '../tools/final1-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {SpriteBank} from '../src/render/sprites.js';
import {TurnClock} from '../src/render/turn-clock.js';
import {previewCatalog} from '../src/preview/catalog.js';
import {previewProp} from '../src/render/props.js';
import {EmotionClock} from '../src/render/emotions.js';

function validate(p){
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  const points=new Set();
  for(let i=0;i<4096;i++){
    assert.ok(palette.has(p.data.subarray(i*4,i*4+4).toString('hex')));
    if(p.data[i*4+3]){
      points.add(i);assert.ok(i%64>0&&i%64<63&&Math.floor(i/64)>0);
    }
  }
  assert.ok(points.size>600);
  assert.equal(Math.max(...points)>>6,63);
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
test('six imported standing turn poses are palette-safe and grounded',()=>{
  const raw=readStandingTurn();
  assert.equal(raw.length,6);
  for(const p of raw)validate(p);
});
test('final4 replaces every reserved fallback, retains timings and physical body, and preserves all other sheets',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final4-'));
  try{
    const old=buildMasterPreview(path.join(tmp,'prior'),{final3:true});
    const dir=buildMasterPreview(path.join(tmp,'new'),{final4:true});
    const a=loadSprites(old,STATES),b=loadSprites(dir,STATES);
    assert.deepEqual(b.problems,[]);
    assert.equal(b.visualFinal4,true);assert.equal(a.visualFinal4,undefined);
    const m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
    const idle=readSheet(dir,'rest_breathe',m)[0],poses=readSheet(dir,'turn_stand',m);
    assert.deepEqual(poses[0].data,idle.data);
    assert.deepEqual(poses[5].data,mirrorPose(idle).data);
    const raw=readStandingTurn();
    for(let i=1;i<5;i++)assert.deepEqual(poses[i].data,matchFur(scalePose(raw[i],.88)).data);
    for(const p of poses)validate(p);
    assert.equal(new Set(poses.map(p=>p.data.toString('base64'))).size,6);
    assert.equal(b.animations.turn_stand.frames/b.animations.turn_stand.fps,.5);
    const retired=new Set();
    for(const [name,target] of Object.entries(modernFallbacks)){
      const x=a.animations[name],y=b.animations[name],z=b.animations[target];
      assert.equal(y.file,z.file);assert.equal(y.frames,z.frames);
      assert.ok(Math.abs(x.frames/x.fps-y.frames/y.fps)<1e-10);
      assert.equal(x.loop,y.loop);assert.equal(x.next,y.next);
      retired.add(x.file);
      assert.equal(fs.existsSync(path.join(dir,x.file)),false);
    }
    assert.equal(previewCatalog(a).reserve.length,11);
    assert.deepEqual(previewCatalog(b).reserve,[]);
    assert.equal(Object.keys(b.animations).length,62);
    for(const anim of Object.values(b.animations))if(anim.file){
      assert.equal(anim.frameW,64);assert.equal(anim.frameH,64);
    }
    for(const n of fs.readdirSync(old).filter(n=>n.endsWith('.png')&&!retired.has(n)))
      assert.deepEqual(fs.readFileSync(path.join(old,n)),fs.readFileSync(path.join(dir,n)),n);
    const bank=new SpriteBank();
    bank.set=a;const before=bank.bodySize(2);
    bank.set=b;assert.deepEqual(bank.bodySize(2),before);
    assert.deepEqual(before,{w:88,h:52});
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('standing turn is a visual override, never used for walking, sleep, contact or a changed support',()=>{
  const c=new TurnClock(),turn={name:'turn_stand',frames:6,fps:12,frameW:64,frameH:64};
  const base={anim:{name:'rest_breathe',frameW:64,frameH:64},frame:0};
  const p={state:'idle',stateSerial:1,time:0,facing:1,mode:'ground',ctx:{},support:{src:1}};
  assert.equal(c.sample(p,base,turn).view,base);
  p.facing=-1;
  for(let i=0;i<6;i++){
    p.time=1+i/12;
    const old=JSON.stringify(p),v=c.sample(p,base,turn);
    assert.equal(v.view.anim,turn);assert.equal(v.view.frame,i);assert.equal(v.facing,1);
    assert.equal(JSON.stringify(p),old);
  }
  p.time=1.5;assert.deepEqual(c.sample(p,base,turn),{view:base,facing:-1});
  p.time=2;p.facing=1;assert.equal(c.sample(p,base,turn).facing,-1);
  p.time=2.1;p.ctx.gentleHand=true;
  assert.deepEqual(c.sample(p,base,turn),{view:base,facing:1});
  p.time=3;p.ctx={};p.state='walk';p.facing=-1;
  assert.equal(c.sample(p,base,turn).view,base);
  p.time=4;p.state='idle';p.facing=1;p.asleep=true;
  assert.equal(c.sample(p,base,turn).view,base);
  p.time=5;p.asleep=false;c.sample(p,base,turn);
  p.time=6;p.facing=-1;p.support={src:2};
  assert.equal(c.sample(p,base,turn).view,base);
  const fx=new EmotionClock();
  p.brain={hunger:.9};
  assert.deepEqual(fx.sample(p,{anim:turn,frame:0},{x:0,y:0,w:40,h:30},false,true,true),[]);
});
test('modern fallback preview displays the matching separate meal or mandarin prop',()=>{
  const view=name=>({anim:{name,frameW:64,frameH:64},frame:0});
  const box={x:12,y:30,w:40,h:34,head:{x:40,y:30},muzzleX:50};
  assert.match(previewProp(view('daily_eat_small'),0,box,true,true).key,/^melon:1:/);
  assert.match(previewProp(view('daily_eat_last'),0,box,true,true).key,/^melon:2:/);
  assert.match(previewProp(view('rare_mandarin'),0,box,true,true).key,/^orange:/);
  assert.equal(previewProp(view('rare_mandarin'),0,box,true,false),null);
});
