// A visual override only. The physical direction already belongs to Pet.
// The sheet is authored right-to-left; mirror once for the reverse turn.
export class TurnClock {
  constructor(){this.reset();}
  reset(){this.last=null;this.active=null;this.next=-Infinity;}
  sample(p,view,anim,quiet=false,contact=false){
    const facing=p.facing<0?-1:1,now=p.time;
    const compatible=anim?.name==='turn_sit'&&p.state==='sit'&&view.anim?.name==='sit'||
      anim?.name==='turn_stand'&&p.state==='idle'&&['rest_breathe','rest_blink','rest_ears'].includes(view.anim?.name);
    const eligible=compatible&&anim.frames===6&&anim.fps===12&&
      p.mode==='ground'&&!p.asleep&&
      !quiet&&!contact&&!p.ctx?.quiet&&!p.ctx?.hovered&&!p.ctx?.gentleHand&&
      !p.ctx?.grab&&!p.ctx?.pointerDown&&!p.dailyCue&&!p.rare?.cue&&!p.micro?.cue&&p.script?.name!=='stroked';
    const previous=this.last;
    this.last={facing,eligible,serial:p.stateSerial,src:p.support?.src};
    const same=previous?.serial===p.stateSerial&&previous?.src===p.support?.src;
    if(this.active&&(!eligible||!same||this.active.to!==facing||now-this.active.since>=.5))
      this.active=null;
    if(!this.active&&eligible&&same&&previous?.eligible&&previous.facing!==facing&&now>=this.next){
      this.active={from:previous.facing,to:facing,since:now};
      this.next=now+.65;
    }
    if(!this.active)return {view,facing};
    return {view:{anim,frame:Math.min(5,Math.floor(Math.max(0,now-this.active.since)*12+1e-8)),missing:null},facing:this.active.from};
  }
}
