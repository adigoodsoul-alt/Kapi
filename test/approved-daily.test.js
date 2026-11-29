import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {readApprovedDailyFrames,approvedDailyTracks} from '../tools/approved-daily-art.js';
import {readExpressiveFrames} from '../tools/expressive-art.js';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {motionHint} from '../src/render/motion.js';
import {Animator} from '../src/render/animator.js';
import {EmotionClock,previewEmotions} from '../src/render/emotions.js';

test('42 imported daily poses retain palette, transparency, connected body and ground anchor',()=>{
  const frames=readApprovedDailyFrames(),palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  assert.equal(frames.length,42);
  for(const [f,p] of frames.entries()){
    const points=new Set();let bottom=-1;
    for(let i=0;i<4096;i++){
      assert.ok(palette.has(p.data.subarray(i*4,i*4+4).toString('hex')),String(f));
      if(!p.data[i*4+3])continue;
      assert.ok(i%64>=8&&i%64<56&&Math.floor(i/64)>=16,String(f));
      bottom=i>>6;points.add(i);
    }
    assert.ok(points.size>200,String(f));assert.equal(bottom,63,String(f));
    const visit=[points.values().next().value];points.delete(visit[0]);
    for(let k=0;k<visit.length;k++){
      const i=visit[k],x=i%64,y=i>>6;
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)continue;
        const n=i+dy*64+dx;if(points.delete(n))visit.push(n);
      }
    }
    assert.equal(points.size,0,String(f));
  }
});
test('daily preview builds all tracks with exact imported pixels and does not change expressive pack',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-daily-approved-'));
  try{
    const old=buildMasterPreview(path.join(tmp,'expressive'),{expressive:true});
    const dir=buildMasterPreview(path.join(tmp,'daily'),{approvedDaily:true});
    const set=loadSprites(dir,STATES),prior=loadSprites(old,STATES);
    assert.deepEqual(set.problems,[]);assert.deepEqual(prior.problems,[]);
    assert.equal(set.emotionEffects,true);
    const frames=readApprovedDailyFrames(),seat=readExpressiveFrames()[23];
    for(const [name,{indices,animation}] of Object.entries(approvedDailyTracks)){
      const p=PNG.sync.read(fs.readFileSync(path.join(dir,name+'.png')));
      assert.equal(set.animations[name].frames,indices.length);
      assert.equal(set.animations[name].fps,animation.fps);
      assert.equal(set.animations[name].frameW,64);assert.equal(set.animations[name].frameH,64);
      const distinct=new Set();
      indices.forEach((f,i)=>{
        const q=new PNG({width:64,height:64});PNG.bitblt(p,q,i*64,0,64,64,0,0);
        assert.deepEqual(q.data,(f===-1?seat:frames[f]).data);
        distinct.add(q.data.toString('base64'));
      });
      assert.ok(distinct.size>1,name);
    }
    for(const name of ['walk','run','climb','jump','sleep','living_chew','idle_calm','scared_motion','affection','rare_scratch','rare_dream'])
      assert.deepEqual(fs.readFileSync(path.join(dir,name+'.png')),fs.readFileSync(path.join(old,name+'.png')),name);
    for(const name of ['living_mandarin','living_bath','living_butterfly'])assert.equal(set.animations[name].frameW,64);
    assert.equal(prior.animations.play_roll,undefined);
    const seatTrack=PNG.sync.read(fs.readFileSync(path.join(dir,'sit.png')));
    const sitDown=PNG.sync.read(fs.readFileSync(path.join(dir,'rest_sit_down.png')));
    const last=new PNG({width:64,height:64}),first=new PNG({width:64,height:64});
    PNG.bitblt(sitDown,last,sitDown.width-64,0,64,64,0,0);
    PNG.bitblt(seatTrack,first,0,0,64,64,0,0);
    assert.deepEqual(first.data,last.data);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
const set={animations:{play_roll:{name:'play_roll',frames:6,fps:5,loop:false},
  play:{name:'play',frames:5,fps:6,loop:true},fall:{name:'fall',frames:1,fps:1,loop:true}}};
test('roll is optional, only at playFinish on a sufficiently wide floor and yields to physical interrupts',()=>{
  const p={state:'play',intentPhase:'playFinish',mode:'ground',x:200,body:{w:100},
    support:{kind:'floor',x1:0,x2:400},ctx:{quiet:false}};
  assert.equal(motionHint(p,set),'play_roll');
  assert.equal(motionHint(p,{animations:{}}),null);
  p.intentPhase='playInvite';assert.equal(motionHint(p,set),null);
  p.intentPhase='playFinish';p.x=20;assert.equal(motionHint(p,set),null);
  p.x=200;p.support.kind='window';assert.equal(motionHint(p,set),null);
  p.support.kind='floor';p.ctx.quiet=true;assert.equal(motionHint(p,set),null);
  p.ctx.quiet=false;
  const a=new Animator(()=>0);a.apply(set);
  assert.equal(a.update(p.state,1,0,motionHint(p,set)).anim.name,'play_roll');
  assert.equal(a.update(p.state,1,5,motionHint(p,set)).frame,5);
  p.state='fall';p.mode='air';
  assert.equal(a.update(p.state,2,.1,motionHint(p,set)).anim.name,'fall');
});
test('play roll sparks are a bounded visual reaction, not a repeating effect',()=>{
  const c=new EmotionClock(),p={mode:'ground',state:'play',intentPhase:'playFinish',stateSerial:1,time:0};
  const v={anim:{name:'play_roll',frameW:64,frameH:64},frame:0},box={x:12,y:30,w:40,h:34};
  assert.equal(c.sample(p,v,box,false,true).length,1);
  p.time=2;assert.deepEqual(c.sample(p,v,box,false,true),[]);
  p.state='fall';p.mode='air';assert.deepEqual(c.sample(p,v,box,false,true),[]);
  assert.equal(previewEmotions(v,box,0,true).length,1);
});
