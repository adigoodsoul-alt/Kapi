// Visual-only effects, hand-pixelled to match the approved concept.
// One bounded cue at a time; no simulation mutation or random draws.
const shapes={
  heart:['.rr.rr.','rrrrrrr','rrrrrrr','.rrrrr.','..rrr..','...r...'],
  blush:['..s..s..s','.s..s..s.','s..s..s..'],
  attention:['y..yy..y','yy.yy.yy','.y.yy.y.','...yy...'],
  shock:['yy..yy','yy..yy','yy..yy','.y..y.','......','.y..y.'],
  zzz:['.......pppp','.........p.','........p..','.......pppp','....ppp....','.....p.....','....ppp....','pp.........','.p.........','pp.........'],
  drop:['..a..','..aa.','.aaa.','aaawa','aaaaa','.aaa.'],
  strain:['v...v..v','.v..v.v.','..v....'],
  spark:['...y.....','...y...y.','.yyyy.yyy','...y...y.','...y.....'],
};
function kind(p,view,quiet,enabled){
  if(!enabled||quiet||p.mode!=='ground')return null;
  const n=view.anim?.name;
  if(p.asleep&&p.state==='sleep')return 'zzz';
  if(p.state==='scared')return 'shock';
  if(p.state==='play'&&n==='play_roll'&&p.intentPhase==='playFinish')return 'spark';
  if(!['idle','sit'].includes(p.state))return null;
  if(p.dailyCue==='wary'||n==='daily_wary')return 'drop';
  if(p.dailyCue==='delight'||n==='daily_delight'||n==='daily_satisfied')return 'spark';
  if(n==='affection'||p.script?.name==='stroked'&&p.intentPhase==='enjoyContact')return 'heart';
  if(n==='alert'||n==='living_butterfly')return 'attention';
  if(p.rare?.cue==='rare_sneeze'||p.rare?.cue==='rare_hiccup')return 'strain';
  return null;
}
export class EmotionClock{
  constructor(){this.reset();}
  reset(){this.cue=null;this.serial=null;this.since=0;}
  sample(p,view,box,quiet,enabled){
    const cue=kind(p,view,quiet,enabled);
    if(cue!==this.cue||p.stateSerial!==this.serial){
      this.cue=cue;this.serial=p.stateSerial;this.since=p.time;
    }
    return emotionLayers(cue,Math.max(0,p.time-this.since),view,box);
  }
}
export function emotionLayers(cue,age,view,box){
  if(!cue||!shapes[cue]||!view.anim||!box?.w)return [];
  // Sleep is periodic; all other effects are one-shot per semantic cue.
  const t=cue==='zzz'?age%18:age;
  const duration=cue==='zzz'?2.4:cue==='heart'?1.8:1.2;
  if(t>=duration)return [];
  const a=view.anim,head=(box.head?.x??box.x+box.w*.72)-a.frameW/2,top=box.y-a.frameH;
  const rows=shapes[cue],w=Math.max(...rows.map(r=>r.length));
  const rise=cue==='heart'||cue==='zzz'?Math.floor(t*3):0;
  const result=[{rows,x:Math.round(head-w/2),y:top-rows.length-2-rise,upright:cue==='zzz'||cue==='shock',key:cue+':'+rise+':'+box.x+':'+box.y}];
  if(cue==='heart')result.push({rows:shapes.blush,x:Math.round(head-5),y:top+Math.round(box.h*.38),key:'blush:'+box.x+':'+box.y});
  return result;
}
export function previewEmotions(view,box,age,enabled){
  if(!enabled)return [];
  const cue={sleep:'zzz',rare_dream:'zzz',scared:'shock',scared_motion:'shock',affection:'heart',alert:'attention',daily_delight:'spark',daily_satisfied:'spark',daily_wary:'drop',rare_sneeze:'strain',rare_hiccup:'strain',play_roll:'spark'}[view.anim?.name];
  return emotionLayers(cue,age%4,view,box);
}
