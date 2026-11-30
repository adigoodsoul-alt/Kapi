// Offline sampling of the live presentation path, using a packaged stock set.
// No real desktop input, profile, network or image rendering is required.
import fs from 'node:fs';
import path from 'node:path';
import {PNG} from 'pngjs';
import {Pet} from '../src/behavior/pet.js';
import {World} from '../src/world/world.js';
import {makeRng} from '../src/behavior/rng.js';
import {STATES} from '../src/behavior/states.js';
import {loadSprites} from '../src/render/manifest.js';
import {measureFrame} from '../src/render/frame-geometry.js';
import {expression} from '../src/behavior/expression.js';
import {Animator} from '../src/render/animator.js';
import {MotionClock,motionHint,moodHint} from '../src/render/motion.js';
import {livingHint,propHint,encounterProp} from '../src/render/props.js';
import {TurnClock} from '../src/render/turn-clock.js';
import {EmotionClock} from '../src/render/emotions.js';
import {CueClock} from '../src/render/cue-clock.js';
import {SpriteBank} from '../src/render/sprites.js';
import {bodyRect,propRect,covered,fitPresentation,fitLayer} from '../src/render/visual-bounds.js';
import {AnimationStats} from '../src/render/animation-stats.js';
import {layouts,union,simulatedUser,randomWindows,iconGrid} from '../test/helpers.js';
import {animationCoverage} from './animation-coverage.js';

const dir=path.resolve(process.argv[2]??'dist/Kapi-2.0.0-rc.8-win-x64/resources/app/sprites');
const label=process.argv[3]??'rc8-visual-coverage';
if(!/^[a-z0-9-]+$/.test(label))throw Error('invalid label');
const set=loadSprites(dir,STATES),bank=new SpriteBank();
if(set.problems.length)throw Error('invalid stock pack');
const matrix=animationCoverage(set);bank.set=set;
for(const a of Object.values(set.animations)){
  if(!a.file)continue;
  const key=a.file+':'+a.frames;
  if(bank.boxes.has(key))continue;
  const sheet=PNG.sync.read(fs.readFileSync(path.join(dir,a.file)));
  bank.images.set(a.file,true);
  bank.boxes.set(key,Array.from({length:a.frames},(_,i)=>{
    const p=new PNG({width:a.frameW,height:a.frameH});
    PNG.bitblt(sheet,p,i*a.frameW,0,a.frameW,a.frameH,0,0);
    return measureFrame(p.data,p.width,p.height,true);
  }));
}
const traits={
  balanced:{shyness:.67,laziness:.71,curiosity:.56,playfulness:.57},
  calm:{shyness:.3,laziness:.85,curiosity:.2,playfulness:.2},
  curious:{shyness:.25,laziness:.3,curiosity:.95,playfulness:.55},
  playful:{shyness:.2,laziness:.15,curiosity:.65,playfulness:.95},
};
const result=[];
for(const [name,personality] of Object.entries(traits)){
  const seed=21,body={w:88,h:52},world=new World(body),mons=layouts(1)[0],rng=makeRng(seed);
  const icons=iconGrid(mons[0]);
  const update=()=>world.update({monitors:mons,overlay:union(mons),windows:randomWindows(rng,mons,3),icons});
  update();
  const p=new Pet({body,personality,seed}),vr=makeRng(7),a=new Animator(()=>vr.next());
  const motion=new MotionClock(),turns=new TurnClock(),fx=new EmotionClock(),cues=new CueClock();
  const user=simulatedUser(seed,mons),stats=new AnimationStats();
  p.spawn(world);a.apply(set);
  let samples=0,clippedBefore=0,clippedAfter=0,layerClipped=0,layerSamples=0,maxShift=0;
  for(let i=0;i<216000;i++){
    const t=i/60;
    if(i%1800===0)update();
    p.step(1/60,{world,hour:12,...user(t,p,1/60)});
    motion.sample(p);
    if(i%3)continue;
    const hint=cues.sample(p,livingHint(p,motionHint(p,set)||expression(p)||moodHint(p,set),bank),set);
    const base=a.update(p.state,p.stateSerial,.05,hint,{distance:motion.distance,scale:2});
    const turn=p.state==='idle'?set.animations.turn_stand:set.animations.turn_sit;
    const {view,facing}=turns.sample(p,base,turn,false);
    const box=bank.box(view.anim,view.frame),scale=2;
    const x=Math.round(p.x),y=Math.round(p.y);
    const pos=fitPresentation(view.anim,bank.envelope(view.anim),x,y,facing,scale,world.areas,p.mode==='held');
    const prop=propHint(p,view,false,box,true),enc=encounterProp(p),effects=fx.sample(p,view,box,false,true,true);
    if(box?.w){
      samples++;
      if(!covered(bodyRect(view.anim,box,x,y,facing,scale),world.areas))clippedBefore++;
      if(!covered(bodyRect(view.anim,box,pos.x,pos.y,facing,scale),world.areas))clippedAfter++;
    }
    maxShift=Math.max(maxShift,Math.hypot(pos.x-x,pos.y-y));
    for(const layer of [prop,enc,...effects].filter(Boolean)){
      layerSamples++;
      const fitted=fitLayer(layer,pos.x,pos.y,facing,scale,world.areas);
      if(!covered(propRect(fitted,pos.x,pos.y,facing,scale),world.areas))layerClipped++;
    }
    stats.sample(view.anim?.name,[prop,enc].filter(Boolean).map(l=>l.key.split(':')[0]),.05,true,
      effects.map(l=>l.key.split(':')[0]));
  }
  const row={name,samples,clippedBefore,clippedAfter,layerSamples,layerClipped,maxShift,...stats.drain()};
  result.push(row);
  console.log(JSON.stringify({name,samples,clippedBefore,clippedAfter,layerSamples,layerClipped,maxShift,
    tracks:Object.keys(row.tracks).length,scenes:row.scenes}));
}
const seen=new Set(result.flatMap(r=>Object.keys(r.tracks)));
const report={matrix:matrix.map(r=>({...r,observed:seen.has(r.name)})),results:result};
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync(path.join('dist',label+'.json'),JSON.stringify(report,null,2));
console.log('Observed '+seen.size+' / '+matrix.length+' named entries');
