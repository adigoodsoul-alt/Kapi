import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readTurnFrames,mirrorPose} from '../tools/final3-art.js';
import {readSheet,scalePose} from '../tools/polish-art.js';
import {matchFur} from '../tools/final1-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {TurnClock} from '../src/render/turn-clock.js';
import {EmotionClock,emotionLayers,previewEmotions} from '../src/render/emotions.js';
import {PreviewPaintCache} from '../src/preview/paint-cache.js';
import {Renderer} from '../src/render/renderer.js';
import {drawProp} from '../src/render/props.js';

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
test('six imported turn poses preserve the palette, anchor and a connected silhouette',()=>{
  const frames=readTurnFrames();assert.equal(frames.length,6);
  for(const p of frames)validate(p);
});
test('final3 adds real front and three-quarter poses with exact mirrored endpoints and preserves final2',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final3-'));
  try{
    const old=buildMasterPreview(path.join(tmp,'prior'),{final2:true});
    const dir=buildMasterPreview(path.join(tmp,'new'),{final3:true});
    const a=loadSprites(old,STATES),b=loadSprites(dir,STATES);
    assert.deepEqual(b.problems,[]);
    assert.equal(b.visualFinal3,true);assert.equal(a.visualFinal3,undefined);
    const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json'),'utf8'));
    const poses=readSheet(dir,'turn_sit',manifest),seat=readSheet(dir,'sit',manifest)[0];
    assert.deepEqual(poses[0].data,seat.data);
    assert.deepEqual(poses[5].data,mirrorPose(seat).data);
    const raw=readTurnFrames();
    for(let i=1;i<5;i++)assert.deepEqual(poses[i].data,matchFur(scalePose(raw[i],.88)).data);
    for(const p of poses)validate(p);
    assert.equal(new Set(poses.map(p=>p.data.toString('base64'))).size,6);
    assert.equal(b.animations.turn_sit.frames/b.animations.turn_sit.fps,.5);
    assert.equal(Object.keys(b.animations).length,Object.keys(a.animations).length+1);
    for(const name of fs.readdirSync(old).filter(n=>n.endsWith('.png')))
      assert.deepEqual(fs.readFileSync(path.join(old,name)),fs.readFileSync(path.join(dir,name)),name);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
const view=name=>({anim:{name,frameW:64,frameH:64},frame:0,missing:null});
const turn={name:'turn_sit',frames:6,fps:12,frameW:64,frameH:64};
const pet=()=>({state:'sit',stateSerial:1,mode:'ground',time:0,facing:1,ctx:{},support:{src:1},brain:{trust:.8,hunger:.1}});
test('seated turn displays all intermediate frames in both directions without mutating simulation',()=>{
  const clock=new TurnClock(),p=pet(),base=view('sit');
  assert.equal(clock.sample(p,base,turn).view,base);
  p.facing=-1;p.time=1;
  for(let i=0;i<6;i++){
    p.time=1+i/12;
    const before=JSON.stringify(p),v=clock.sample(p,base,turn);
    assert.equal(v.view.anim,turn);assert.equal(v.view.frame,i);assert.equal(v.facing,1);
    assert.equal(JSON.stringify(p),before);
  }
  p.time=1.5;assert.deepEqual(clock.sample(p,base,turn),{view:base,facing:-1});
  p.time=2;p.facing=1;assert.equal(clock.sample(p,base,turn).facing,-1);
  p.time=2.5;assert.deepEqual(clock.sample(p,base,turn),{view:base,facing:1});
});
test('turn cancels immediately for contact, missing artwork, changed support and physical states',()=>{
  const base=view('sit');
  for(const interrupt of ['hovered','gentleHand','pointerDown','grab','quiet','asleep','rare','support','state','missing']){
    const clock=new TurnClock(),p=pet();
    clock.sample(p,base,turn);p.time=1;p.facing=-1;
    assert.equal(clock.sample(p,base,turn).view.anim,turn);
    p.time=1.1;
    if(interrupt==='rare')p.rare={cue:'rare_mandarin'};
    else if(interrupt==='support')p.support={src:2};
    else if(interrupt==='state'){p.state='fall';p.mode='air';}
    else if(interrupt==='asleep')p.asleep=true;
    else p.ctx[interrupt]=true;
    assert.deepEqual(clock.sample(p,base,interrupt==='missing'?null:turn),{view:base,facing:-1},interrupt);
  }
  const clock=new TurnClock(),p=pet();p.state='idle';
  clock.sample(p,view('rest_breathe'),turn);p.facing=-1;p.time=1;
  assert.equal(clock.sample(p,view('rest_breathe'),turn).view.anim.name,'rest_breathe');
  // Hover established before the direction changes must not start a turn.
  p.state='sit';p.ctx.hovered=true;clock.sample(p,base,turn);p.facing=1;
  assert.equal(clock.sample(p,base,turn).view,base);
});
const box={x:14,y:32,w:36,h:32,head:{x:39,y:32}};
test('four extra effects follow actual cues, expire and preserve old packs',()=>{
  const p=pet(),clock=new EmotionClock();
  const cue=(name,final3=true,quiet=false)=>clock.sample(p,view(name),box,quiet,true,final3);
  assert.match(cue('affection')[0].key,/^doubleHeart:/);
  p.time=2;assert.deepEqual(cue('affection'),[]);
  p.time=3;p.brain.trust=.5;
  assert.match(cue('affection')[0].key,/^heart:/);
  p.time=4;assert.match(cue('daily_sniff')[0].key,/^question:/);
  assert.equal(cue('daily_sniff')[0].upright,true);
  p.time=6;assert.deepEqual(cue('daily_sniff'),[]);
  p.brain.hunger=.8;p.time=7;
  assert.match(cue('sit')[0].key,/^carrot:/);
  p.time=9;assert.deepEqual(cue('sit'),[]);
  p.stateSerial++;p.time=10;assert.deepEqual(cue('sit'),[]);
  p.time=33;p.stateSerial++;assert.match(cue('sit')[0].key,/^carrot:/);
  p.brain.hunger=.1;p.rare={active:{name:'bath'}};p.time=34;
  const first=cue('living_bath')[0];assert.match(first.key,/^bubbles:/);
  p.time=34.5;assert.ok(cue('living_bath')[0].y<first.y);
  p.time=35.5;assert.deepEqual(cue('living_bath'),[]);
  p.time=37;assert.match(cue('living_bath')[0].key,/^bubbles:/);
  assert.deepEqual(cue('living_bath',true,true),[]);
  p.mode='air';assert.deepEqual(cue('living_bath'),[]);
  p.mode='ground';p.brain.trust=.9;
  assert.match(cue('affection',false)[0].key,/^heart:/);
  assert.deepEqual(cue('daily_sniff',false),[]);
  assert.deepEqual(cue('living_bath',false),[]);
  assert.deepEqual(cue('turn_sit'),[]);
  for(const [name,kind] of [['affection','doubleHeart'],['daily_sniff','question'],['living_chew','carrot'],['living_bath','bubbles']])
    assert.ok(previewEmotions(view(name),box,0,true,true)[0].key.startsWith(kind+':'));
});
test('new effects remain outside hit testing; upright question and reverse preview are cached correctly',()=>{
  const ctx={save(){},restore(){},translate(){},scale(){},drawImage(){},fillRect(){},clearRect(){}};
  const r=new Renderer({getContext:()=>ctx}),v=view('sit'),bank={image:()=>({}),box:()=>box};
  for(const facing of [-1,1])for(const kind of ['doubleHeart','question','carrot','bubbles']){
    const plain=r.drawPet(v,100,150,facing,2,bank);
    const fx=emotionLayers(kind,0,v,box);
    assert.deepEqual(r.drawPet(v,100,150,facing,2,bank,null,null,fx),plain);
  }
  const fx=emotionLayers('question',0,v,box)[0],fills=[];
  ctx.fillRect=(...args)=>fills.push(args);
  const a=drawProp(ctx,fx,100,150,1,2),first=fills[0][0]-a.x;
  fills.length=0;const b=drawProp(ctx,fx,100,150,-1,2);
  assert.equal(fills[0][0]-b.x,first);
  const cache=new PreviewPaintCache(),frame={anim:turn,frame:0,previewFacing:1};
  assert.equal(cache.needsPaint(true,frame),true);
  assert.equal(cache.needsPaint(true,frame),false);
  assert.equal(cache.needsPaint(true,{...frame,previewFacing:-1}),true);
});
