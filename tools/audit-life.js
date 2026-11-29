// Offline deterministic soak: no desktop sensors, real profile or network.
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {layouts,makeScene,simulatedUser,iconGrid,randomWindows,DT,union} from '../test/helpers.js';
import {makeRng} from '../src/behavior/rng.js';

const profiles={
  calm:{shyness:.3,laziness:.85,curiosity:.2,playfulness:.2},
  curious:{shyness:.25,laziness:.3,curiosity:.95,playfulness:.55},
  playful:{shyness:.2,laziness:.15,curiosity:.65,playfulness:.95},
  shy:{shyness:.95,laziness:.55,curiosity:.4,playfulness:.3},
};
const hours=Number(process.argv[2]??48);
if(!Number.isInteger(hours)||hours<1||hours>72)throw Error('hours must be 1–72');
const controlled=process.argv.includes('--controlled');
const seedArg=process.argv.find(a=>a.startsWith('--seed='));
const controlledSeed=Number(seedArg?.split('=')[1]??42);
const startHour=Number(process.argv.find(a=>a.startsWith('--hour='))?.split('=')[1]??7);
if(!Number.isInteger(controlledSeed)||controlledSeed<1||controlledSeed>2147483647||
  !Number.isFinite(startHour)||startHour<0||startHour>=24)throw Error('invalid seed/hour');
const tag=process.argv.find(a=>a.startsWith('--tag='))?.split('=')[1];
if(tag&&!/^[a-zA-Z0-9-]+$/.test(tag))throw Error('invalid tag');
const results=[];
for(const [index,[name,personality]] of Object.entries(profiles).entries()){
  const seed=controlled?controlledSeed:41+index;
  const mons=layouts(4)[controlled?0:index],rng=makeRng(seed);
  const icons=iconGrid(mons[0]);
  const {pet,world}=makeScene(mons,{seed,personality,icons,windows:randomWindows(rng,mons,3)});
  pet.brain.memory.trust=.85;
  const user=simulatedUser(seed,mons);
  const states={},actions={},starts={},rare={},phases={},moods={};
  let delightStarts=0,lastCue=null;
  let lastScript,lastRare,lastPhase,off=0,stuck=0,lastPosition='',maxOff=0,maxStuck=0;
  let hungerHigh=0,energyLow=0,violations=0,firstViolation=null,peakHeap=0,quietSocial=0,awakeHighHunger=0;
  let meals=0,previousState='',lastState='',stateRun=0,longest={};
  const start=performance.now(),cpu=process.cpuUsage();
  for(let i=0;i<hours*3600*60;i++){
    const t=i*DT,hour=(startHour+t/3600)%24,daytime=hour>=7&&hour<23;
    const quiet=daytime&&Math.floor(t/600)%6===2;
    if(i%1800===0)world.update({monitors:mons,overlay:union(mons),icons,windows:randomWindows(rng,mons,3)});
    const input=daytime?user(t,controlled?{x:700,y:1032}:pet,DT):{idleSec:3600,cursor:null};
    pet.step(DT,{world,hour,quiet,...input});
    const s=pet.state,a=pet.script?.name??'none';
    states[s]=(states[s]??0)+1;actions[a]=(actions[a]??0)+1;
    const mood=pet.brain.mood??'neutral';
    moods[mood]=(moods[mood]??0)+1;
    if(pet.dailyCue==='delight'&&lastCue!=='delight'&&a==='play')delightStarts++;
    lastCue=pet.dailyCue;
    if(pet.script!==lastScript){starts[a]=(starts[a]??0)+1;lastScript=pet.script;}
    if(pet.rare.cue&&pet.rare.cue!==lastRare)rare[pet.rare.cue]=(rare[pet.rare.cue]??0)+1;
    lastRare=pet.rare.cue;
    if(pet.intentPhase&&pet.intentPhase!==lastPhase)phases[pet.intentPhase]=(phases[pet.intentPhase]??0)+1;
    lastPhase=pet.intentPhase;
    if(s==='eat'&&previousState!=='eat')meals++;
    previousState=s;
    stateRun=s===lastState?stateRun+1:1;lastState=s;
    longest[s]=Math.max(longest[s]??0,stateRun);
    off=pet.mode==='ground'?0:off+1;
    const pos=Math.round(pet.x)+':'+Math.round(pet.y)+':'+s;
    stuck=pos===lastPosition&&['walk','run','climb','fall','jump'].includes(s)?stuck+1:0;lastPosition=pos;
    maxOff=Math.max(maxOff,off);maxStuck=Math.max(maxStuck,stuck);
    if(pet.brain.hunger>.9){hungerHigh++;if(!pet.asleep)awakeHighHunger++;}
    if(pet.needs.energy<.15)energyLow++;
    if(quiet&&['companionship','greet','pester','approachCursor','watchCursor'].includes(a))quietSocial++;
    if(!world.inBounds(pet.x,pet.y)||![pet.x,pet.y,pet.brain.hunger,pet.brain.stress,pet.brain.joy,...Object.values(pet.needs)].every(Number.isFinite)||
      [pet.brain.hunger,pet.brain.stress,pet.brain.joy,...Object.values(pet.needs)].some(v=>v<0||v>1)){
      violations++;firstViolation??={t,s,a,x:pet.x,y:pet.y};
    }
    if(i%3600===0)peakHeap=Math.max(peakHeap,process.memoryUsage().heapUsed);
  }
  const wallMs=performance.now()-start,usage=process.cpuUsage(cpu);
  const pct=o=>Object.fromEntries(Object.entries(o).sort((a,b)=>b[1]-a[1]).map(([k,v])=>[k,+(100*v/(hours*3600*60)).toFixed(2)]));
  const result={name,seed,hours,startHour,controlled,states:pct(states),actions:pct(actions),starts,rare,phases,meals,moods:pct(moods),delightStarts,
    longestSec:Object.fromEntries(Object.entries(longest).map(([k,v])=>[k,+(v*DT).toFixed(2)])),
    maxOffSec:maxOff*DT,maxStuckSec:maxStuck*DT,hungerHighPct:100*hungerHigh/(hours*3600*60),
    awakeHighHungerPct:100*awakeHighHunger/(hours*3600*60),energyLowPct:100*energyLow/(hours*3600*60),
    quietSocialSec:quietSocial*DT,violations,firstViolation,
    wallMs,cpuMs:(usage.user+usage.system)/1000,peakHeapMiB:peakHeap/1048576,
    memory:pet.memorySnapshot(),continuity:pet.continuity?{
      pairs:pet.continuity.pairs,company:pet.continuity.company,
      companyDuration:pet.continuity.companyDuration()}:null};
  results.push(result);
  console.log(JSON.stringify(result));
}
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync(path.join('dist',tag?tag+'.json':controlled?'life-audit-controlled.json':'life-audit.json'),JSON.stringify(results,null,2));
