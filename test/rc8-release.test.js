import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {loadSprites,RESOURCE_LIMITS} from '../src/render/manifest.js';
import {buildMasterPreview} from '../tools/master-art.js';
import {STATES} from '../src/behavior/states.js';
import {measureFrame} from '../src/render/frame-geometry.js';
import {covered,fitRect,bodyRect,propRect,fitPresentation,fitLayer} from '../src/render/visual-bounds.js';
import {CueClock} from '../src/render/cue-clock.js';
import {SpriteBank} from '../src/render/sprites.js';
import {PointerGesture} from '../src/overlay/pointer-gesture.js';
import {Animator} from '../src/render/animator.js';
import {animationCoverage} from '../tools/animation-coverage.js';

const temp=fn=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-rc8-'));
  try{return fn(d);}finally{fs.rmSync(d,{recursive:true,force:true});}};
test('malformed manifests cannot escape the sprite folder, allocate huge sheets or shadow object properties',()=>temp(root=>{
  const dir=path.join(root,'sprites');fs.mkdirSync(dir);
  const png=PNG.sync.write(new PNG({width:64,height:32}));
  fs.writeFileSync(path.join(dir,'good.png'),png);fs.writeFileSync(path.join(root,'outside.png'),png);
  const huge=Buffer.from(png);huge.writeUInt32BE(100000,16);huge.writeUInt32BE(100000,20);
  fs.writeFileSync(path.join(dir,'huge.png'),huge);
  fs.mkdirSync(path.join(dir,'folder.png'));
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({
    scale:1e9,animations:{
      good:{frames:2},
      escape:{frames:1,file:'../outside.png'},
      winEscape:{frames:1,file:'..\\outside.png'},
      device:{frames:1,file:'NUL.png'},
      directory:{frames:1,file:'folder.png'},
      huge:{frames:1},
      tooMany:{frames:100000,file:'good.png'},
      tooFast:{frames:2,file:'good.png',fps:1e9},
      tooSlow:{frames:2,file:'good.png',fps:1e-12},
      constructor:{frames:2,file:'good.png'},
      ['__proto__']:{frames:2,file:'good.png'},
      nextBad:{frames:2,file:'good.png',loop:false,next:'huge'},
      variants:{variants:{constructor:1,good:1}},
    }}));
  const set=loadSprites(dir,['idle']);
  assert.equal(set.scale,3);assert.deepEqual(Object.keys(set.animations).sort(),['good','nextBad']);
  assert.equal(set.animations.nextBad.next,null);
  assert.ok(set.problems.filter(p=>p.level==='error').length>=10);
  assert.equal(Object.prototype.frames,undefined);
  fs.writeFileSync(path.join(dir,'manifest.json'),' '.repeat(RESOURCE_LIMITS.manifest+1));
  assert.match(loadSprites(dir).problems[0].msg,/лимит/);
}));
test('frame measurements are distinct when a sheet is shared with different frame counts',()=>{
  const b=new SpriteBank();
  const a={file:'shared.png',frames:2},c={file:'shared.png',frames:4};
  b.boxes.set('shared.png:2',[{x:3,y:4,w:10,h:8},{x:1,y:2,w:20,h:10}]);
  b.boxes.set('shared.png:4',[{x:0,y:1,w:6,h:7}]);
  assert.equal(b.box(a,0).w,10);assert.equal(b.box(c,0).w,6);
  assert.deepEqual(b.envelope(a),{x:1,y:2,w:20,h:10});
  assert.deepEqual(b.envelope(c),{x:0,y:1,w:6,h:7});
});
test('visual correction respects negative coordinates, joined screens and a gap',()=>{
  const areas=[{x:-800,y:0,w:800,h:600},{x:0,y:0,w:800,h:600},{x:800,y:100,w:400,h:500}];
  assert.deepEqual(fitRect({x:-30,y:0,w:60,h:80},areas),{dx:0,dy:0});
  const rect={x:780,y:10,w:60,h:80};
  const shift=fitRect(rect,areas,128);
  assert.ok(covered({...rect,x:rect.x+shift.dx,y:rect.y+shift.dy},areas));
  assert.deepEqual(fitRect({x:10000,y:10000,w:60,h:80},areas,128),{dx:0,dy:0});
});
test('all packaged body envelopes fit screen corners, preserving the physical anchor during a grab',()=>temp(root=>{
  const dir=buildMasterPreview(path.join(root,'sprites'),{lift:true});
  const set=loadSprites(dir,STATES),area={x:-1280,y:-100,w:1280,h:720};
  assert.deepEqual(set.problems,[]);
  assert.equal(animationCoverage(set).length,63);
  let samples=0;
  for(const a of Object.values(set.animations)){
    if(!a.file)continue;
    const sheet=PNG.sync.read(fs.readFileSync(path.join(dir,a.file)));
    const bank=new SpriteBank(),boxes=[];
    for(let i=0;i<a.frames;i++){
      const p=new PNG({width:a.frameW,height:a.frameH});
      PNG.bitblt(sheet,p,i*a.frameW,0,a.frameW,a.frameH,0,0);
      boxes.push(measureFrame(p.data,p.width,p.height));
    }
    bank.boxes.set(a.file+':'+a.frames,boxes);
    for(const scale of [2,4])for(const facing of [-1,1]){
      for(const x of [area.x+22*scale,area.x+area.w-22*scale]){
        for(const y of [area.y+26*scale,area.y+area.h]){
          const box=bank.envelope(a),pos=fitPresentation(a,box,x,y,facing,scale,[area]);
          assert.ok(covered(bodyRect(a,box,pos.x,pos.y,facing,scale),[area]),a.name);
          assert.deepEqual(fitPresentation(a,box,x,y,facing,scale,[area],true),{x,y});
          samples++;
        }
      }
    }
  }
  assert.equal(samples,61*16);
}));
test('corrected attached layer stays inside screen and preserves its facing',()=>{
  const area={x:0,y:0,w:200,h:200},prop={rows:['r..','..g'],x:15,y:-40,key:'test'};
  const p=fitLayer(prop,10,35,-1,2,[area]);
  assert.ok(covered(propRect(p,10,35,-1,2),[area]));
  assert.deepEqual(p.rows,['..r','g..']);
  assert.equal(fitLayer(prop,100,100,1,2,[area]),prop);
  const hand=new PointerGesture(),anchor={x:100,y:80};
  assert.ok(hand.begin({x:110,y:40},0,anchor));
  const grab=hand.update({x:120,y:50},50);
  assert.deepEqual({x:grab.x+grab.offsetX,y:grab.y+grab.offsetY},{x:110,y:90});
});
test('persistent alert and drowsiness return to live rest instead of holding a final frame forever',()=>{
  const clock=new CueClock(),p={stateSerial:1,time:0,mode:'ground'};
  const set={animations:{alert:{name:'alert',frames:6,fps:6,loop:false},
    drowsy:{name:'drowsy',frames:4,fps:4,loop:false},
    idle:{name:'idle',frames:6,fps:3,loop:true}}};
  const a=new Animator(()=>0);a.apply(set);
  for(const hint of ['alert','drowsy']){
    clock.reset();p.time=0;assert.equal(clock.sample(p,hint,set),hint);
    p.time=1.1;assert.equal(clock.sample(p,hint,set),null);
    assert.equal(a.update('idle',1,0,clock.sample(p,hint,set)).anim.name,'idle');
    p.time=hint==='alert'?8.1:6.1;assert.equal(clock.sample(p,hint,set),hint);
  }
  p.stateSerial++;assert.equal(clock.sample(p,'drowsy',set),'drowsy');
});
