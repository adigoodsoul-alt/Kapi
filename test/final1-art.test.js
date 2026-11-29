import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readFinal1Frames,earPose,matchFur,final1Tracks} from '../tools/final1-art.js';
import {readSheet,scalePose} from '../tools/polish-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {motionHint} from '../src/render/motion.js';
import {expression} from '../src/behavior/expression.js';
import {previewCatalog} from '../src/preview/catalog.js';
import {Animator} from '../src/render/animator.js';

function assertBody(p,palette){
  const points=new Set();
  for(let i=0;i<4096;i++){
    assert.ok(palette.has(p.data.subarray(4*i,4*i+4).toString('hex')));
    if(p.data[i*4+3]){
      points.add(i);
      assert.ok(i%64>0&&i%64<63&&Math.floor(i/64)>0);
    }
  }
  assert.ok(points.size>600);
  assert.equal(Math.max(...points)>>6,63);
  const stack=[points.values().next().value];points.delete(stack[0]);
  for(let j=0;j<stack.length;j++){
    const i=stack[j],x=i%64,y=i>>6;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)continue;
      const n=i+dy*64+dx;if(points.delete(n))stack.push(n);
    }
  }
  assert.equal(points.size,0);
}
test('24 source frames have the canonical palette and a connected grounded body',()=>{
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  const frames=readFinal1Frames();
  assert.equal(frames.length,24);
  for(const p of frames)assertBody(p,palette);
  for(let i=12;i<18;i++)assertBody(earPose(frames[12],frames[i]),palette);
});
test('final1 preview uses four real tracks, preserves prior packs and matches transition endpoints',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final1-'));
  try{
    const prev=buildMasterPreview(path.join(tmp,'prior'),{polished:true});
    const dir=buildMasterPreview(path.join(tmp,'final1'),{final1:true});
    const a=loadSprites(prev,STATES),b=loadSprites(dir,STATES);
    assert.deepEqual(b.problems,[]);assert.equal(b.visualFinal1,true);
    assert.equal(a.visualFinal1,undefined);
    const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
    const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
    const raw=readFinal1Frames();
    const read=n=>readSheet(dir,n,manifest);
    for(const [name,{indices,animation}] of Object.entries(final1Tracks)){
      const frames=read(name);
      assert.equal(frames.length,animation.frames);
      assert.equal(b.animations[name].fps,animation.fps);
      assert.deepEqual(frames[0].data,frames.at(-1).data);
      assert.ok(new Set(frames.map(f=>f.data.toString('base64'))).size>=4);
      for(const [i,p] of frames.entries()){
        assertBody(p,palette);
        if(i>0&&i<frames.length-1)
          assert.deepEqual(p.data,matchFur(name==='rest_ears'?scalePose(earPose(raw[12],raw[indices[i]]),.96):scalePose(raw[indices[i]],.94)).data);
      }
    }
    for(const [n,target] of [['rare_scratch','sit'],['rare_dream','sleep'],['rest_relax','rest_breathe']])
      assert.deepEqual(read(n)[0].data,read(target)[0].data);
    const ears=read('rest_ears');
    for(const f of ears)assert.deepEqual(f.data.subarray(42*64*4),ears[0].data.subarray(42*64*4));
    for(const name of Object.keys(a.animations)){
      if(['idle','rare_scratch','rare_dream','rest_ears'].includes(name)||!a.animations[name].file)continue;
      assert.deepEqual(fs.readFileSync(path.join(dir,b.animations[name].file)),fs.readFileSync(path.join(prev,a.animations[name].file)),name);
    }
    assert.ok(b.animations.idle.variants.some(v=>v.name==='rest_ears'));
    assert.equal(b.animations.rare_scratch.frames/b.animations.rare_scratch.fps,1.2);
    assert.equal(b.animations.rare_dream.frames/b.animations.rare_dream.fps,1.5);
    const {current,reserve}=previewCatalog(b);
    assert.equal(current.length,49);assert.equal(reserve.length,11);
    assert.ok(current.includes('rare_scratch')&&current.includes('rare_dream')&&current.includes('rest_relax'));
    assert.ok(previewCatalog(a).reserve.includes('rare_scratch'));
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('relaxed lying is a bounded visual cue, yields to contact, quiet, expressions and physical interrupts',()=>{
  const set={visualFinal1:true,animations:{rest_relax:{name:'rest_relax',frames:18,fps:4,loop:false,next:'idle'},
    idle:{name:'idle',frames:1,fps:1,loop:true},fall:{name:'fall',frames:1,fps:1,loop:true}}};
  const p={state:'idle',mode:'ground',script:{name:'idle'},stateTime:2,
    body:{w:88},x:100,support:{kind:'floor',x1:0,x2:300},ctx:{}};
  assert.equal(motionHint(p,set),'rest_relax');
  assert.equal(motionHint(p,{animations:set.animations}),null);
  for(const [key,value] of [['hovered',true],['gentleHand',true],['quiet',true],['pointerDown',true],['grab',{}]]){
    p.ctx={[key]:value};assert.equal(motionHint(p,set),null,key);
  }
  p.ctx={};p.x=20;assert.equal(motionHint(p,set),null);p.x=100;
  p.support.kind='window';assert.equal(motionHint(p,set),null);p.support.kind='floor';
  p.stateTime=6.5;assert.equal(motionHint(p,set),null);p.stateTime=3;
  p.rare={cue:'rare_sneeze'};assert.equal(motionHint(p,set),null);p.rare=null;
  p.dailyCue='wary';assert.equal(motionHint(p,set),null);p.dailyCue=null;
  const anim=new Animator(()=>0);anim.apply(set);
  assert.equal(anim.update('idle',1,0,motionHint(p,set)).anim.name,'rest_relax');
  assert.equal(anim.update('idle',1,4.5,motionHint(p,set)).anim.name,'idle');
  p.state='fall';p.mode='air';
  assert.equal(anim.update(p.state,2,0,motionHint(p,set)).anim.name,'fall');
  for(const [state,cue,asleep] of [['sit','rare_scratch',false],['sleep','rare_dream',true]])
    assert.equal(expression({state,mode:'ground',rare:{cue},asleep}),cue);
});
