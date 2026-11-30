import {makeRng} from './rng.js';
const lengths={scratch:1.2,sniff:1,yawn:1.2,stretch:1.2};
const hints={scratch:'rare_scratch',sniff:'daily_sniff',yawn:'daily_yawn',stretch:'motion_stretch'};
// Independent opportunity clock; a single body pose can own the renderer.
// No new physical states and no durable preferences.
export class MicroEvents{
  constructor(seed){
    this.rng=makeRng((seed^0x73be901d)>>>0);
    this.next=this.rng.range(15,40);this.active=null;this.last=null;
  }
  eligible(p){
    if(p.asleep||p.rare.active||p.encounters.object||!p.rare.eligible(p).length||
      (p.script?.priority??0)!==0||p.brain.hunger>=.55)return [];
    return p.state==='sit'?['scratch','yawn']:['sniff','stretch'];
  }
  tick(p){
    const choices=this.eligible(p);
    if(this.active){
      if(p.time>=this.active.until||p.stateSerial!==this.active.serial||
        p.support?.src!==this.active.src||!choices.includes(this.active.name))this.active=null;
      return;
    }
    if(p.time<this.next||!choices.length)return;
    const options=choices.filter(n=>n!==this.last);
    const name=this.rng.pick(options.length?options:choices);
    this.last=name;
    this.active={name,serial:p.stateSerial,src:p.support?.src,until:p.time+lengths[name]};
    this.next=p.time+lengths[name]+this.rng.range(15,40);
  }
  get cue(){return this.active?hints[this.active.name]:null;}
}
