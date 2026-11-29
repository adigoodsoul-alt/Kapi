import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {motion3Animations,motion3Dir,writeMotion3Sheets} from '../tools/motion3-art.js';
import {masterDir,spec,buildMasterPreview} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {Animator} from '../src/render/animator.js';
import {moodHint,motionHint} from '../src/render/motion.js';
import {expression} from '../src/behavior/expression.js';

function frame(dir,name,i=0){
  const src=PNG.sync.read(fs.readFileSync(path.join(dir,name+'.png')));
  const p=new PNG({width:64,height:64});PNG.bitblt(src,p,i*64,0,64,64,0,0);
  return p;
}
test('65 articulated frames use canonical palette, anchor, visible silhouette and no detached parts',()=>{
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  let count=0;
  for(const [name,a] of Object.entries(motion3Animations)){
    const sheet=PNG.sync.read(fs.readFileSync(path.join(motion3Dir,name+'.png')));
    assert.equal(sheet.width,a.frames*64);assert.equal(sheet.height,64);
    const seen=new Set();
    for(let i=0;i<a.frames;i++,count++){
      const p=frame(motion3Dir,name,i),points=new Set();
      let bottom=-1;
      for(let j=0;j<4096;j++){
        assert.ok(palette.has(p.data.subarray(j*4,j*4+4).toString('hex')),name);
        if(!p.data[j*4+3])continue;
        const x=j%64,y=Math.floor(j/64);
        assert.ok(x>0&&x<63&&y>0,name+' margin');
        bottom=y;points.add(j);
      }
      assert.equal(bottom,63,name);assert.ok(points.size>300,name);
      const todo=[points.values().next().value];points.delete(todo[0]);
      for(let k=0;k<todo.length;k++){
        const j=todo[k],x=j%64,y=Math.floor(j/64);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
          if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)continue;
          const n=j+dy*64+dx;
          if(points.delete(n))todo.push(n);
        }
      }
      assert.equal(points.size,0,name+' disconnected frame '+i);
      seen.add(p.data.toString('base64'));
    }
    if(a.frames>1)assert.ok(seen.size>1,name);
  }
  assert.equal(count,65);
});
test('regeneration is byte-identical and rest endpoints use the approved poses',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-motion3-'));
  try{
    writeMotion3Sheets(tmp);
    for(const name of Object.keys(motion3Animations))
      assert.deepEqual(fs.readFileSync(path.join(tmp,name+'.png')),fs.readFileSync(path.join(motion3Dir,name+'.png')));
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
  const idle=frame(masterDir,'canonical_idle').data;
  for(const name of ['motion_land','motion_land_heavy','motion_stretch','rest_wake'])
    assert.deepEqual(frame(motion3Dir,name,motion3Animations[name].frames-1).data,idle);
  assert.deepEqual(frame(motion3Dir,'rest_wake').data,frame(masterDir,'rest/sleep').data);
});
test('new preview selects articulated art; previous version remains selectable',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-motion3-'));
  try{
    const modern=buildMasterPreview(path.join(tmp,'modern'));
    const old=buildMasterPreview(path.join(tmp,'old'),{motion3:false});
    const set=loadSprites(modern,STATES),prior=loadSprites(old,STATES);
    assert.deepEqual(set.problems,[]);assert.deepEqual(prior.problems,[]);
    for(const [name,a] of Object.entries(motion3Animations)){
      assert.deepEqual(fs.readFileSync(path.join(modern,name+'.png')),fs.readFileSync(path.join(motion3Dir,name+'.png')));
      assert.equal(set.animations[name].frames,a.frames);
    }
    assert.notDeepEqual(fs.readFileSync(path.join(modern,'run.png')),fs.readFileSync(path.join(old,'run.png')));
    assert.equal(prior.animations.mood_cheerful,undefined);
    assert.equal(set.animations.run.stride,prior.animations.run.stride);
    assert.equal(set.animations.climb.stride,prior.animations.climb.stride);
    assert.equal(set.animations.walk_motion.stride,prior.animations.walk_motion.stride);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('mood art is optional and subordinate to physical and semantic cues',()=>{
  const set={animations:motion3Animations};
  const p={mode:'ground',state:'idle',stateTime:2,brain:{mood:'cheerful'},needs:{energy:.8}};
  const hint=()=>motionHint(p,set)||expression(p)||moodHint(p,set);
  assert.equal(hint(),'mood_cheerful');
  p.brain.mood='cautious';assert.equal(hint(),'mood_cautious');
  assert.equal(moodHint(p,{animations:{}}),null);
  p.intentPhase='morningSurvey';assert.equal(hint(),'alert');
  p.intentPhase=null;p.dailyCue='stretch';assert.equal(hint(),'motion_stretch');
  p.dailyCue=null;p.state='jump';assert.equal(hint(),'motion_crouch');
  p.state='fall';p.mode='air';assert.equal(moodHint(p,set),null);
  p.mode='ground';p.state='idle';p.asleep=true;assert.equal(moodHint(p,set),null);
  p.asleep=false;p.stateTime=0;assert.equal(moodHint(p,set),null);
});
