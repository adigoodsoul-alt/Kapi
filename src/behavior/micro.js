import {makeRng} from './rng.js';
import {SCRATCH_INTERVAL} from './rare.js';
import {blockedReason} from './activity-stats.js';
const lengths={scratch:1.2,sniff:1,yawn:1.2,stretch:1.2};
const hints={scratch:'rare_scratch',sniff:'daily_sniff',yawn:'daily_yawn',stretch:'motion_stretch'};
// Independent opportunity clock; a single body pose can own the renderer.
// No new physical states and no durable preferences.
export class MicroEvents{
  constructor(seed){
    this.rng=makeRng((seed^0x73be901d)>>>0);
    this.next=this.rng.range(15,40);this.active=null;this.last=null;
    this.nextDiagnostic=0;
  }
  cancel(p){
    if(this.active)p.activityStats?.add('micro',this.active.name,'cancelled');
    this.active=null;
  }
  eligible(p){
    if(p.asleep||p.rare.active||p.encounters.object||!p.rare.eligible(p).length||
      (p.script?.priority??0)!==0||p.brain.hunger>=.55)return [];
    return p.state==='sit'?['scratch','yawn']:['sniff','stretch'];
  }
  tick(p){
    const choices=this.eligible(p);
    if(this.active){
      if(p.stateSerial!==this.active.serial||
        p.support?.src!==this.active.src||!choices.includes(this.active.name))this.cancel(p);
      else if(p.time>=this.active.until){
        p.activityStats?.add('micro',this.active.name,'completed');
        this.active=null;
      }
      return;
    }
    if(p.time<this.next)return;
    if(!choices.length){
      if(p.time>=this.nextDiagnostic){
        this.nextDiagnostic=p.time+5;
        p.activityStats?.add('micro','scheduler',p.rare.active||p.encounters.object?'occupied':blockedReason(p));
      }
      return;
    }
    const available=choices.filter(n=>n!=='scratch'||(p.rare.cooldowns.scratch??0)<=p.time);
    if(!available.length)return;
    const options=available.filter(n=>n!==this.last);
    const name=this.rng.pick(options.length?options:available);
    if(name==='scratch')p.rare.cooldowns.scratch=p.time+SCRATCH_INTERVAL;
    this.last=name;
    this.active={name,serial:p.stateSerial,src:p.support?.src,until:p.time+lengths[name]};
    p.activityStats?.add('micro',name,'starts');
    this.next=p.time+lengths[name]+this.rng.range(15,40);
  }
  get cue(){return this.active?hints[this.active.name]:null;}
}
