// One ephemeral, world-space encounter. No persistent screen geometry.
import {makeRng} from './rng.js';
export class Encounters {
  constructor(seed){
    this.rng=makeRng((seed^0x6bb2a13f)>>>0);
    this.next=this.rng.range(120,240);
    this.object=null;
  }
  clear(){this.object=null;}
  tick(p){
    const c=p.ctx, o=this.object;
    if(o){
      const floor=c.world.findSupport(o.src,o.x);
      if(c.quiet||c.grab||p.mode!=='ground'||p.support?.src!==o.src||
          Math.abs(p.x-o.x)>600||p.time>=o.until||!floor||floor.y!==o.y||floor.kind!=='floor')this.clear();
      return;
    }
    if(p.time<this.next||c.quiet||c.grab||c.pointerDown||p.mode!=='ground'||p.asleep||p.rare.active||
        p.support?.kind!=='floor'||p.micro?.active||c.hovered||c.gentleHand||p.needs.energy<.45||
        p.brain.stress>.25||p.brain.hunger>.65||!['idle','sit'].includes(p.state)||
        !['idle','sit','wander'].includes(p.script?.name))return;
    const s=p.support, margin=Math.max(60,p.body.w/2);
    const candidates=[p.x-260,p.x+260].filter(x=>x>=s.x1+margin&&x<=s.x2-margin);
    if(!candidates.length)return;
    // Temperament changes the odds, not whether the activity exists.
    if(!this.rng.chance(.4+.6*p.persona.curiosity)){this.next=p.time+60;return;}
    this.object={kind:'butterfly',src:s.src,x:this.rng.pick(candidates),y:s.y,
      started:p.time,until:p.time+45};
    this.next=p.time+this.rng.range(300,600);
  }
}
