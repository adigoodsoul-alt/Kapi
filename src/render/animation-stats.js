// Aggregate actual visible selections, not every rendered frame or input.
// Delta batches remain bounded and contain only known presentation names.
export const SCENES=['melon','orange','bath','fly','worldfly'];
const valid=name=>typeof name==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(name);
export class AnimationStats{
  constructor(){this.tracks=Object.create(null);this.scenes=Object.create(null);this.lastTrack=null;this.lastScenes=[];}
  sample(track,scenes,dt,visible){
    const seconds=Number.isFinite(dt)?Math.max(0,Math.min(dt,.25)):0;
    track=visible&&valid(track)?track:null;
    scenes=visible?[...new Set(scenes.filter(n=>SCENES.includes(n)))]:[];
    const add=(map,name,start)=>{
      if(!name||(!Object.hasOwn(map,name)&&Object.keys(map).length>=256))return;
      const r=map[name]??={starts:0,seconds:0};r.starts+=start?1:0;r.seconds+=seconds;
    };
    add(this.tracks,track,track!==this.lastTrack);
    for(const n of scenes)add(this.scenes,n,!this.lastScenes.includes(n));
    this.lastTrack=track;this.lastScenes=scenes;
  }
  drain(){
    const result={tracks:this.tracks,scenes:this.scenes};
    this.tracks=Object.create(null);this.scenes=Object.create(null);
    return result;
  }
}
export function mergeStats(total,delta,allowed){
  for(const [kind,names] of [['tracks',allowed],['scenes',SCENES]]){
    const rows=delta?.[kind];
    if(!rows||typeof rows!=='object'||Array.isArray(rows))continue;
    for(const name of names){
      if(!valid(name)||!Object.hasOwn(rows,name))continue;
      const r=rows[name];
      if(!Number.isSafeInteger(r?.starts)||r.starts<0||r.starts>10000||
        !Number.isFinite(r.seconds)||r.seconds<0||r.seconds>120)continue;
      const map=total[kind];
      if(!Object.hasOwn(map,name)&&Object.keys(map).length>=256)continue;
      const v=map[name]??={starts:0,seconds:0};
      v.starts+=r.starts;v.seconds+=r.seconds;
    }
  }
}
