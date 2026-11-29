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
  doubleHeart:['.........ss.ss','.........sssss','..........sss.','..rr.rr....s..','.rrrrrrr......','.rrrrrrr......','..rrrrr.......','...rrr........','....r.........'],
  question:['.pppp.','pp..pp','....pp','...pp.','..pp..','..pp..','......','..pp..'],
  carrot:['......l.l','.....lgl.','.....og..','...oohho.','..ohffo..','.offfo...','.offo....','ofoo.....','.o.......'],
  bubbles:['......aaaa.','.....aw..ba','.....a...ba','......aaaa.','.aaa.......','aw.ba......','aaaa.......'],
};
function kind(p,view,quiet,enabled,final3){
  if(!enabled||quiet||p.mode!=='ground')return null;
  const n=view.anim?.name;
  if(final3&&(n==='turn_sit'||n==='turn_stand'))return null;
  if(p.asleep&&p.state==='sleep')return 'zzz';
  if(p.state==='scared')return 'shock';
  if(p.state==='play'&&n==='play_roll'&&p.intentPhase==='playFinish')return 'spark';
  if(final3&&n==='living_chew'&&p.state==='eat'&&p.brain?.hunger>=.65)return 'carrot';
  if(!['idle','sit'].includes(p.state))return null;
  if(p.dailyCue==='wary'||n==='daily_wary')return 'drop';
  if(p.dailyCue==='delight'||n==='daily_delight'||n==='daily_satisfied')return 'spark';
  if(n==='affection'||p.script?.name==='stroked'&&p.intentPhase==='enjoyContact')
    return final3&&p.brain?.trust>=.75?'doubleHeart':'heart';
  if(final3&&n==='living_bath'&&p.rare?.active?.name==='bath')return 'bubbles';
  if(final3&&(n==='daily_sniff'||n==='alert'&&['survey','routeSurvey','morningSurvey'].includes(p.intentPhase)))return 'question';
  if(n==='alert'||n==='living_butterfly')return 'attention';
  if(p.rare?.cue==='rare_sneeze'||p.rare?.cue==='rare_hiccup')return 'strain';
  if(final3&&!p.rare?.cue&&!p.ctx?.gentleHand&&!p.ctx?.hovered&&p.brain?.hunger>=.75&&
      ['sit','rest_breathe','rest_blink'].includes(n))return 'carrot';
  return null;
}
export class EmotionClock{
  constructor(){this.reset();}
  reset(){this.cue=null;this.serial=null;this.since=0;this.nextCarrot=-Infinity;this.carrotAllowed=false;}
  sample(p,view,box,quiet,enabled,final3=false){
    const cue=kind(p,view,quiet,enabled,final3);
    if(cue!==this.cue||p.stateSerial!==this.serial){
      this.cue=cue;this.serial=p.stateSerial;this.since=p.time;
      this.carrotAllowed=cue==='carrot'&&p.time>=this.nextCarrot;
      if(this.carrotAllowed)this.nextCarrot=p.time+25;
    }
    if(cue==='carrot'&&!this.carrotAllowed)return [];
    return emotionLayers(cue,Math.max(0,p.time-this.since),view,box);
  }
}
export function emotionLayers(cue,age,view,box){
  if(!cue||!shapes[cue]||!view.anim||!box?.w)return [];
  // Sleep and bath bubbles are periodic; other effects expire per cue.
  const t=cue==='zzz'?age%18:cue==='bubbles'?age%2.8:age;
  const duration=cue==='zzz'?2.4:cue==='heart'||cue==='doubleHeart'?1.8:1.2;
  if(t>=duration)return [];
  const a=view.anim,head=(box.head?.x??box.x+box.w*.72)-a.frameW/2,top=box.y-a.frameH;
  const rows=shapes[cue],w=Math.max(...rows.map(r=>r.length));
  const rise=cue==='heart'||cue==='doubleHeart'||cue==='zzz'?Math.floor(t*3):cue==='bubbles'?Math.floor(t*8):0;
  const x=cue==='bubbles'?-22:Math.round(head-w/2);
  const y=cue==='bubbles'?-14-rows.length-rise:top-rows.length-2-rise;
  const result=[{rows,x,y,upright:['zzz','shock','question'].includes(cue),key:cue+':'+x+':'+y}];
  if(cue==='heart'||cue==='doubleHeart'){
    const x=Math.round(head-5),y=top+Math.round(box.h*.38);
    result.push({rows:shapes.blush,x,y,key:'blush:'+x+':'+y});
  }
  return result;
}
export function previewEmotions(view,box,age,enabled,final3=false){
  if(!enabled)return [];
  const name=view.anim?.name;
  const extra=final3?{affection:'doubleHeart',daily_sniff:'question',living_chew:'carrot',living_bath:'bubbles'}:{};
  const cue=extra[name]??{sleep:'zzz',rare_dream:'zzz',scared:'shock',scared_motion:'shock',affection:'heart',alert:'attention',daily_delight:'spark',daily_satisfied:'spark',daily_wary:'drop',rare_sneeze:'strain',rare_hiccup:'strain',play_roll:'spark'}[name];
  return emotionLayers(cue,cue==='bubbles'?age:age%4,view,box);
}
