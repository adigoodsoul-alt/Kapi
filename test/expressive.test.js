import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {readExpressiveFrames,expressiveTracks} from '../tools/expressive-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {EmotionClock,emotionLayers,previewEmotions} from '../src/render/emotions.js';
import {Renderer} from '../src/render/renderer.js';
import {drawProp} from '../src/render/props.js';

test('34 imported expressive poses have the approved palette, connected silhouette and anchor',()=>{
  const frames=readExpressiveFrames(),pal=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  assert.equal(frames.length,34);
  for(const p of frames){
    const points=new Set();let bottom=-1;
    for(let i=0;i<4096;i++){
      assert.ok(pal.has(p.data.subarray(i*4,i*4+4).toString('hex')));
      if(p.data[i*4+3]){points.add(i);bottom=i>>6;assert.ok(i%64>=8&&i%64<56);}
    }
    assert.ok(points.size>200);assert.equal(bottom,63);
    const queue=[points.values().next().value];points.delete(queue[0]);
    for(let k=0;k<queue.length;k++){
      const i=queue[k],x=i%64,y=i>>6;
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)continue;
        const n=i+dy*64+dx;if(points.delete(n))queue.push(n);
      }
    }
    assert.equal(points.size,0);
  }
});
test('expressive build preserves prior approved motion and opt-in compatibility',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-expressive-'));
  try{
    const old=buildMasterPreview(path.join(tmp,'approved'),{approved:true});
    const dir=buildMasterPreview(path.join(tmp,'expressive'),{expressive:true});
    const a=loadSprites(dir,STATES),b=loadSprites(old,STATES);
    assert.deepEqual(a.problems,[]);assert.deepEqual(b.problems,[]);
    assert.equal(a.emotionEffects,true);assert.equal(b.emotionEffects,undefined);
    const frames=readExpressiveFrames();
    for(const [name,{indices}] of Object.entries(expressiveTracks)){
      const p=PNG.sync.read(fs.readFileSync(path.join(dir,name+'.png')));
      assert.equal(a.animations[name].frames,indices.length);
      assert.equal(a.animations[name].frameW,64);
      indices.forEach((f,i)=>{
        const q=new PNG({width:64,height:64});PNG.bitblt(p,q,i*64,0,64,64,0,0);
        assert.deepEqual(q.data,frames[f].data);
      });
    }
    for(const name of ['walk','run','climb','jump','sleep','living_chew','idle_calm'])
      assert.deepEqual(fs.readFileSync(path.join(dir,name+'.png')),fs.readFileSync(path.join(old,name+'.png')));
    for(const name of ['living_mandarin','living_bath','living_butterfly'])assert.equal(a.animations[name].frameW,64);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
const view=name=>({anim:{name,frameW:64,frameH:64},frame:0});
const box={x:12,y:30,w:40,h:34};
test('emotions expire, reset on new cue, suppress in quiet and physical movement, and sleep repeats sparsely',()=>{
  const c=new EmotionClock(),p={mode:'ground',state:'sit',stateSerial:1,time:0};
  const sample=(name,quiet=false,enabled=true)=>c.sample(p,view(name),box,quiet,enabled);
  assert.equal(sample('affection').length,2);
  p.time=2;assert.equal(sample('affection').length,0);
  assert.equal(sample('alert').length,1);
  assert.deepEqual(sample('alert',true),[]);
  p.mode='air';assert.deepEqual(sample('affection'),[]);
  p.mode='ground';p.state='sleep';p.asleep=true;p.stateSerial++;
  assert.equal(sample('sleep')[0].upright,true);
  p.time=6;assert.deepEqual(sample('sleep'),[]);
  p.time=20;assert.equal(sample('sleep').length,1);
  assert.deepEqual(sample('sleep',false,false),[]);
  assert.ok(previewEmotions(view('affection'),box,0,true).length===2);
  assert.deepEqual(previewEmotions(view('affection'),box,0,false),[]);
});
test('separate effects are included in dirty bounds but never hitbox; glyph stays upright',()=>{
  const fills=[],clears=[],ctx={save(){},restore(){},translate(){},scale(){},drawImage(){},fillRect(...a){fills.push(a);},clearRect(...a){clears.push(a);}};
  const r=new Renderer({getContext:()=>ctx}),v=view('sleep'),bank={image:()=>({}),box:()=>box};
  const plain=r.drawPet(v,100,100,1,2,bank);
  const effect=emotionLayers('zzz',1,v,box);
  assert.deepEqual(r.drawPet(v,100,100,1,2,bank,null,null,effect),plain);
  const dirty={...r.dirty};assert.ok(dirty.y<=100+effect[0].y*2);
  r.clear();assert.deepEqual(clears.at(-1),[dirty.x-2,dirty.y-2,dirty.w+4,dirty.h+4]);
  fills.length=0;const a=drawProp(ctx,effect[0],100,100,1,2);const first=fills[0][0]-a.x;
  fills.length=0;const b=drawProp(ctx,effect[0],100,100,-1,2);assert.equal(fills[0][0]-b.x,first);
});
