import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {readApprovedFrames,approvedTracks} from '../tools/approved-art.js';
import {buildMasterPreview,spec,masterDir} from '../tools/master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';

test('imported concepts preserve exactly 44 normalized poses without background or disconnected effects',()=>{
  const source=readApprovedFrames();
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  assert.equal(Object.values(source).flat().length,44);
  for(const [name,frames] of Object.entries(source))for(const p of frames){
    const points=new Set();
    let bottom=-1;
    for(let i=0;i<4096;i++){
      assert.ok(palette.has(p.data.subarray(i*4,i*4+4).toString('hex')),name);
      if(p.data[i*4+3]){
        assert.ok(i%64>=8&&i%64<56&&Math.floor(i/64)>=20,name);
        points.add(i);bottom=Math.floor(i/64);
      }
    }
    assert.ok(points.size>200,name);
    assert.equal(bottom,63,name);
    const visit=[points.values().next().value];points.delete(visit[0]);
    for(let k=0;k<visit.length;k++){
      const i=visit[k],x=i%64,y=Math.floor(i/64);
      for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)continue;
        const n=i+dy*64+dx;if(points.delete(n))visit.push(n);
      }
    }
    assert.equal(points.size,0,name);
  }
});

test('approved preview uses the imported pixel data, correct alias sizes and old compatible fallback',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-approved-'));
  try{
    const dir=buildMasterPreview(path.join(tmp,'approved'),{approved:true});
    const set=loadSprites(dir,STATES),source=readApprovedFrames();
    assert.deepEqual(set.problems,[]);
    for(const [name,{poses,animation}] of Object.entries(approvedTracks)){
      const png=PNG.sync.read(fs.readFileSync(path.join(dir,name+'.png')));
      assert.equal(set.animations[name].frames,animation.frames);
      assert.equal(set.animations[name].frameW,64);assert.equal(set.animations[name].frameH,64);
      poses.forEach(([group,i],j)=>{
        const frame=new PNG({width:64,height:64});
        PNG.bitblt(png,frame,j*64,0,64,64,0,0);
        assert.deepEqual(frame.data,source[group][i].data);
      });
    }
    for(const name of ['walk_motion','run','climb']){
      const a=set.animations[name];
      assert.equal(a.frames,4);assert.ok(a.stride);
      assert.notDeepEqual(fs.readFileSync(path.join(dir,name+'.png')),
        fs.readFileSync(path.join(masterDir,'motion3',name+'.png')));
    }
    for(const name of ['living_mandarin','living_bath','living_butterfly']){
      assert.equal(set.animations[name].frameW,64);assert.equal(set.animations[name].frameH,64);
    }
    assert.deepEqual(fs.readFileSync(path.join(dir,'groom.png')),
      fs.readFileSync(path.join(masterDir,'daily','groom.png')));
    assert.deepEqual(fs.readFileSync(path.join(dir,'idle_calm.png')),
      fs.readFileSync(path.resolve('sprites','idle_calm.png')));
    assert.equal(set.animations.mood_cheerful,undefined);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
