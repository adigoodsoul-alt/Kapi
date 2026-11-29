import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {buildMasterPreview,spec} from '../tools/master-art.js';
import {readSheet,scalePose} from '../tools/polish-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {measureFrame,previewGeometry} from '../src/render/frame-geometry.js';
import {propHint,previewProp} from '../src/render/props.js';
import {emotionLayers} from '../src/render/emotions.js';

const area=p=>{let n=0;for(let i=3;i<p.data.length;i+=4)if(p.data[i]>=16)n++;return n;};
const spread=frames=>Math.max(...frames.map(area))/Math.min(...frames.map(area))-1;
function withPacks(fn){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-polish-'));
  try{
    const old=buildMasterPreview(path.join(tmp,'daily'),{approvedDaily:true});
    const dir=buildMasterPreview(path.join(tmp,'polished'),{polished:true});
    fn(old,dir,loadSprites(old,STATES),loadSprites(dir,STATES));
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
test('polished registration reduces rest-to-walk size discontinuity and seated scale oscillation',()=>withPacks((old,dir,a,b)=>{
  const before=readSheet(old,'rest_breathe',a),after=readSheet(dir,'rest_breathe',b);
  const walk=readSheet(dir,'walk',b);
  const gap=f=>Math.abs(area(walk[0])/area(f[0])-1);
  assert.ok(gap(before)>.45);
  assert.ok(gap(after)<.18,'rest/walk '+gap(after));
  const oldSit=readSheet(old,'sit',a),newSit=readSheet(dir,'sit',b);
  assert.ok(spread(oldSit)>.3);
  assert.ok(spread(newSit)<.12,'sit '+spread(newSit));
  console.log('registration: rest/walk area gap',gap(before).toFixed(3),'->',gap(after).toFixed(3),
    '; sit spread',spread(oldSit).toFixed(3),'->',spread(newSit).toFixed(3));
  assert.deepEqual(b.problems,[]);assert.equal(b.alignedProps,true);
  assert.equal(a.alignedProps,undefined);
  assert.deepEqual(b.animations.idle.variants.map(v=>v.name),['rest_breathe','rest_blink']);
  const palette=new Set(['00000000',...spec.palette.map(v=>v.slice(1)+'ff')]);
  for(const name of ['rest_breathe','rest_blink','sit','rest_sit_down','rest_stand_up','rest_lie_idle','rest_lie_sit','rest_wake','wake','wake_motion','motion_land','motion_land_heavy','motion_stretch','affection','alert','daily_delight']){
    const frames=readSheet(dir,name,b);
    for(const p of frames){
      const box=measureFrame(p.data,64,64);
      assert.equal(box.y+box.h,64,name);
      assert.ok(box.x>0&&box.x+box.w<64,name);
      for(let i=0;i<p.data.length;i+=4)
        assert.ok(palette.has(p.data.subarray(i,i+4).toString('hex')),name);
    }
    assert.equal(b.animations[name].frames,a.animations[name].frames);
    assert.equal(b.animations[name].fps,a.animations[name].fps);
  }
  for(const name of ['walk','walk_motion','run','climb','jump','motion_rise','motion_apex','motion_descent','groom','dragged','play_roll','sleep','living_chew','idle_calm'])
    assert.deepEqual(fs.readFileSync(path.join(dir,name+'.png')),fs.readFileSync(path.join(old,name+'.png')),name);
  assert.equal(b.animations.land_soft.frames,a.animations.land_soft.frames);
}));
test('rest transitions, loop boundaries and end-of-wake/landing use exact shared key poses',()=>withPacks((old,dir,a,b)=>{
  const first=n=>readSheet(dir,n,b)[0].data,last=n=>readSheet(dir,n,b).at(-1).data;
  for(const [x,y] of [['rest_sit_down','sit'],['rest_stand_up','rest_breathe'],
    ['rest_lie_idle','sleep'],['rest_lie_sit','sleep'],['rest_wake','rest_breathe'],
    ['wake','rest_breathe'],['wake_motion','rest_breathe'],['motion_land','rest_breathe'],
    ['motion_land_heavy','rest_breathe'],['motion_stretch','rest_breathe']])
    assert.deepEqual(last(x),first(y),x+' -> '+y);
  assert.deepEqual(first('rest_sit_down'),first('rest_breathe'));
  assert.deepEqual(first('rest_lie_idle'),first('rest_breathe'));
  assert.deepEqual(first('rest_lie_sit'),first('sit'));
  assert.deepEqual(first('rest_wake'),first('sleep'));
  assert.deepEqual(first('rest_stand_up'),first('sit'));
  for(const name of ['rest_breathe','rest_blink','sit','motion_stretch'])
    assert.deepEqual(first(name),last(name),name);
}));
test('frame measurements attach the fruit to an actual head pixel and preserve legacy hit bounds',()=>withPacks((old,dir,a,b)=>{
  for(const [i,p] of readSheet(dir,'sit',b).entries()){
    const box=measureFrame(p.data,64,64,true),plain=measureFrame(p.data,64,64);
    const {head,muzzleX,...rect}=box;
    assert.deepEqual(rect,plain);
    assert.ok(p.data[(head.y*64+head.x)*4+3]>=16);
    const v={anim:b.animations.living_mandarin,frame:i};
    const prop=previewProp(v,0,box);
    assert.equal(prop.y+prop.rows.length,head.y-64+1);
    assert.ok(Math.abs(prop.x+4-(head.x-32))<=1);
    assert.equal(previewProp(v,0,plain).y,-38);
    const heart=emotionLayers('heart',0,v,box)[0];
    assert.ok(heart.y+heart.rows.length<=plain.y-64);
  }
  for(const [i,p] of readSheet(dir,'living_chew',b).entries()){
    const box=measureFrame(p.data,64,64,true);
    const v={anim:b.animations.living_chew,frame:i};
    const prop=propHint({state:'eat',mode:'ground'},v,false,box);
    assert.equal(prop.x+5,box.muzzleX-32);
    assert.equal(prop.y+prop.rows.length,0);
  }
}));
test('uniform resampling is deterministic, and preview leaves room for 2x art and rising symbols',()=>{
  const p=new PNG({width:64,height:64});p.data.fill(255,(63*64+32)*4,(63*64+33)*4);
  assert.deepEqual(scalePose(p,1).data,p.data);
  assert.deepEqual(scalePose(p,1.18).data,scalePose(p,1.18).data);
  assert.throws(()=>scalePose(p,0));
  const g=previewGeometry({frameW:64,frameH:64},2);
  assert.equal(g.scale,2);
  assert.ok(g.baseY-64*g.scale>=28);
  assert.ok(g.height-g.baseY>=8);
});
