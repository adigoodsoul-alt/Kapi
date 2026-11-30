// Aggregate actual visible selections, not every rendered frame or input.
// Delta batches remain bounded and contain only known presentation names.
import {activityKeys,outcomeNames} from '../behavior/activity-stats.js';
export const SCENES=['melon','orange','bath','fly','worldfly'];
export const EFFECTS=['heart','blush','attention','shock','zzz','drop','strain','spark','doubleHeart','question','carrot','bubbles'];
const valid=name=>typeof name==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(name);
export class AnimationStats{
  constructor(){this.tracks=Object.create(null);this.scenes=Object.create(null);this.effects=Object.create(null);this.lastTrack=null;this.lastScenes=[];this.lastEffects=[];}
  sample(track,scenes,dt,visible,effects=[]){
    const seconds=Number.isFinite(dt)?Math.max(0,Math.min(dt,.25)):0;
    track=visible&&valid(track)?track:null;
    scenes=visible?[...new Set(scenes.filter(n=>SCENES.includes(n)))]:[];
    effects=visible?[...new Set(effects.filter(n=>EFFECTS.includes(n)))]:[];
    const add=(map,name,start)=>{
      if(!name||(!Object.hasOwn(map,name)&&Object.keys(map).length>=256))return;
      const r=map[name]??={starts:0,seconds:0};r.starts+=start?1:0;r.seconds+=seconds;
    };
    add(this.tracks,track,track!==this.lastTrack);
    for(const n of scenes)add(this.scenes,n,!this.lastScenes.includes(n));
    for(const n of effects)add(this.effects,n,!this.lastEffects.includes(n));
    this.lastTrack=track;this.lastScenes=scenes;this.lastEffects=effects;
  }
  drain(){
    const result={tracks:this.tracks,scenes:this.scenes,effects:this.effects};
    this.tracks=Object.create(null);this.scenes=Object.create(null);this.effects=Object.create(null);
    return result;
  }
}
export function mergeStats(total,delta,allowed,limit=120){
  for(const [kind,names] of [['tracks',allowed],['scenes',SCENES],['effects',EFFECTS]]){
    const rows=delta?.[kind];
    if(!rows||typeof rows!=='object'||Array.isArray(rows))continue;
    for(const name of names){
      if((kind==='tracks'&&!valid(name))||!Object.hasOwn(rows,name))continue;
      const r=rows[name];
      if(!Number.isSafeInteger(r?.starts)||r.starts<0||r.starts>Math.max(10000,limit*1000)||
        !Number.isFinite(r.seconds)||r.seconds<0||r.seconds>limit)continue;
      const map=total[kind]??=Object.create(null);
      if(!Object.hasOwn(map,name)&&Object.keys(map).length>=256)continue;
      const v=map[name]??={starts:0,seconds:0};
      v.starts+=r.starts;v.seconds+=r.seconds;
    }
  }
  const rows=delta?.activities;
  if(!rows||typeof rows!=='object'||Array.isArray(rows))return;
  const map=total.activities??=Object.create(null);
  for(const key of activityKeys){
    if(!Object.hasOwn(rows,key))continue;
    const row=rows[key];
    if(!row||typeof row!=='object'||Array.isArray(row))continue;
    for(const outcome of outcomeNames){
      if(!Object.hasOwn(row,outcome))continue;
      const n=row[outcome];
      if(!Number.isSafeInteger(n)||n<0||n>Math.max(10000,limit*1000))continue;
      const dest=map[key]??=Object.create(null);
      dest[outcome]=(dest[outcome]??0)+n;
    }
  }
}
