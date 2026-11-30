// Offline comparison of naturally selected activities, not forced demos.
// Uses only synthetic scenes and a separate deterministic visual RNG.
import fs from 'node:fs';
import path from 'node:path';
import {Pet} from '../src/behavior/pet.js';
import {World} from '../src/world/world.js';
import {makeRng} from '../src/behavior/rng.js';
import {STATES} from '../src/behavior/states.js';
import {loadSprites} from '../src/render/manifest.js';
import {expression} from '../src/behavior/expression.js';
import {Animator} from '../src/render/animator.js';
import {MotionClock,motionHint,moodHint} from '../src/render/motion.js';
import {livingHint} from '../src/render/props.js';

const set=loadSprites(path.resolve('dist/Kapi-2.0.0-rc.3-win-x64/resources/app/sprites'),STATES);
if(set.problems.length)throw Error('invalid RC3 fixture');
const bank={set,image:a=>a};
const dt=1/60,seconds=Number(process.argv[2]??1800),label=process.argv[3]??'audit';
if(!Number.isInteger(seconds)||seconds<60||seconds>7200||!/^[a-z0-9-]+$/.test(label))throw Error('invalid audit args');
const results=[];
for(const hour of [2,12,18])for(const seed of [1,7]){
  const body={w:88,h:52},world=new World(body);
  const monitor={x:0,y:0,w:1920,h:1080,work:{x:0,y:0,w:1920,h:1032}};
  world.update({monitors:[monitor],overlay:monitor,windows:[
    {id:1,x:250,y:550,w:520,h:430},{id:2,x:850,y:300,w:600,h:640}],icons:[]});
  const pet=new Pet({body,seed,personality:{shyness:.5,laziness:.5,curiosity:.5,playfulness:.5}});
  pet.spawn(world,1000);
  const rng=makeRng(seed^0x73c1),anim=new Animator(()=>rng.next()),motion=new MotionClock();
  anim.apply(set);
  const actions={},tracks={},rare={},stateSeconds={};
  let action=null,track=null,event=null;
  for(let i=0;i<seconds*60;i++){
    pet.step(dt,{world,hour,idleSec:0,cursor:{x:1800,y:100,vx:0,vy:0}});
    motion.sample(pet);
    stateSeconds[pet.state]=(stateSeconds[pet.state]??0)+dt;
    const name=pet.script?.name;
    if(name!==action){if(name)actions[name]=(actions[name]??0)+1;action=name;}
    const cue=pet.rare.cue;
    if(cue!==event){if(cue)rare[cue]=(rare[cue]??0)+1;event=cue;}
    if(i%3===0){
      const hint=livingHint(pet,motionHint(pet,set)||expression(pet)||moodHint(pet,set),bank);
      const view=anim.update(pet.state,pet.stateSerial,3*dt,hint,{distance:motion.distance,scale:2});
      const n=view.anim?.name;
      if(n!==track){if(n)tracks[n]=(tracks[n]??0)+1;track=n;}
    }
  }
  results.push({hour,seed,seconds,actions,tracks,rare,stateSeconds:Object.fromEntries(Object.entries(stateSeconds).map(([k,v])=>[k,+v.toFixed(1)]))});
}
fs.writeFileSync(path.resolve('dist','activity-'+label+'.json'),JSON.stringify(results,null,2));
for(const r of results)console.log(JSON.stringify({hour:r.hour,seed:r.seed,actions:Object.keys(r.actions).length,tracks:Object.keys(r.tracks).length,rare:r.rare,states:r.stateSeconds,selected:r.actions}));
