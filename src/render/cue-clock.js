// A prolonged intention should not freeze a one-shot gesture on its final
// frame. Keep the underlying activity and physical state untouched.
export class CueClock{
  constructor(){this.reset();}
  reset(){this.key=null;this.since=0;}
  sample(p,hint,set){
    const key=p.stateSerial+':'+(hint??'');
    if(key!==this.key){this.key=key;this.since=p.time;}
    if(!['alert','drowsy'].includes(hint)||p.mode!=='ground')return hint;
    const a=set?.animations?.[hint];
    if(!a||a.loop||a.variants||a.next)return hint;
    const duration=a.frames/a.fps;
    // Rest between expressions; persistent watching stays a watching
    // intention even when the body returns to its natural idle cycle.
    const pause=hint==='alert'?7:5;
    return (p.time-this.since)%(duration+pause)<duration?hint:null;
  }
}
