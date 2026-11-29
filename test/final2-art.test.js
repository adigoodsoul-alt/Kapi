import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readFinal2Frames,final2Tracks} from '../tools/final2-art.js';
import {readSheet,scalePose} from '../tools/polish-art.js';
import {matchFur} from '../tools/final1-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {measureFrame} from '../src/render/frame-geometry.js';
import {propHint,previewProp,livingHint,encounterProp} from '../src/render/props.js';
import {Renderer} from '../src/render/renderer.js';
import {expression} from '../src/behavior/expression.js';

const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
function validate(p){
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
test('36 final2 source poses have connected palette-safe silhouettes and a shared anchor',()=>{
  const frames=readFinal2Frames();assert.equal(frames.length,36);
  for(const f of frames)validate(f);
});
test('final2 six tracks use their own imported poses, exact endpoints, and preserve the rest of final1',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final2-'));
  try{
    const old=buildMasterPreview(path.join(tmp,'prior'),{final1:true});
    const dir=buildMasterPreview(path.join(tmp,'new'),{final2:true});
    const a=loadSprites(old,STATES),b=loadSprites(dir,STATES);
    assert.deepEqual(b.problems,[]);
    assert.equal(b.visualFinal1,true);assert.equal(b.visualFinal2,true);
    assert.equal(a.visualFinal2,undefined);
    const m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
    const read=n=>readSheet(dir,n,m);
    const frames=readFinal2Frames().map(f=>matchFur(scalePose(f,.96)));
    const seat=read('sit')[0],idle=read('rest_breathe')[0];
    for(const [name,{indices,animation}] of Object.entries(final2Tracks)){
      const actual=read(name),track=b.animations[name];
      assert.equal(track.file,name+'.png');assert.equal(track.frames,indices.length);
      assert.equal(track.fps,animation.fps);assert.equal(track.loop,animation.loop);
      assert.ok(new Set(actual.map(f=>f.data.toString('base64'))).size>=4,name);
      for(const [i,p] of actual.entries()){
        validate(p);
        const n=indices[i];assert.deepEqual(p.data,(n===-1?seat:n===-2?idle:frames[n]).data);
      }
      if(name!=='drowsy')assert.deepEqual(actual[0].data,actual.at(-1).data);
    }
    assert.equal(b.animations.daily_sniff.frames/b.animations.daily_sniff.fps,1);
    assert.equal(b.animations.daily_satisfied.frames/b.animations.daily_satisfied.fps,1);
    assert.equal(b.animations.living_mandarin.frames/b.animations.living_mandarin.fps,1.2);
    assert.equal(b.animations.living_butterfly.frames/b.animations.living_butterfly.fps,2);
    for(const name of fs.readdirSync(old).filter(n=>n.endsWith('.png'))){
      if(Object.hasOwn(final2Tracks,name.slice(0,-4)))continue;
      assert.deepEqual(fs.readFileSync(path.join(old,name)),fs.readFileSync(path.join(dir,name)),name);
    }
    assert.equal(Object.keys(b.animations).length,Object.keys(a.animations).length);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
const view=name=>({anim:{name,frameW:64,frameH:64,file:name+'.png'},frame:0});
test('final2 props use current head geometry, animate water, and leave the body hitbox unchanged',()=>{
  const frames=readFinal2Frames();
  for(const [name,index] of [['living_bath',1],['living_mandarin',8],['living_butterfly',14]]){
    const v=view(name),p=matchFur(scalePose(frames[index],.96)),box=measureFrame(p.data,64,64,true);
    const a=previewProp(v,0,box,true),b=previewProp(v,.25,box,true);
    assert.ok(a&&b);
    assert.notEqual(a.key,b.key);
    if(name==='living_bath'){
      assert.notDeepEqual(a.rows,b.rows);
      assert.deepEqual(a.rows.slice(3),b.rows.slice(3));
      assert.equal(a.y+a.rows.length,0);
      assert.equal(previewProp(v,0,box).key,'bath');
    }
    if(name==='living_mandarin')
      assert.equal(a.y+a.rows.length,box.head.y-64+1);
    if(name==='living_butterfly')
      assert.ok(a.x>box.muzzleX-32);
    const ctx={save(){},restore(){},translate(){},scale(){},drawImage(){},fillRect(){},clearRect(){}};
    const renderer=new Renderer({getContext:()=>ctx}),bank={image:()=>({}),box:()=>box};
    for(const facing of [-1,1]){
      const hit=renderer.drawPet(v,100,150,facing,2,bank);
      assert.deepEqual(renderer.drawPet(v,100,150,facing,2,bank,a),hit);
    }
  }
});
test('independent butterfly observation uses the new track without creating a second butterfly',()=>{
  const v=view('living_butterfly');
  const bank={set:{visualFinal2:true,animations:{living_butterfly:v.anim}},image:a=>a};
  const p={state:'idle',mode:'ground',intentPhase:'watchButterfly',time:1,
    encounters:{object:{x:200,y:300,started:0}}};
  assert.equal(livingHint(p,expression(p),bank),'living_butterfly');
  assert.equal(propHint(p,v,false,null,true),null);
  assert.ok(encounterProp(p));
  assert.equal(encounterProp(p,true),null);
  bank.set.visualFinal2=false;assert.equal(livingHint(p,'alert',bank),'alert');
  bank.set.visualFinal2=true;bank.image=()=>null;assert.equal(livingHint(p,'alert',bank),'alert');
  bank.image=a=>a;p.mode='air';assert.equal(livingHint(p,'alert',bank),'alert');
  assert.equal(encounterProp(p),null);
});
