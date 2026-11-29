import {makeRng} from './rng.js';
const DURATIONS={sneeze:.7,scratch:1.2,hiccup:.8,dream:1.5,mandarin:2.4};
// Independent seeded stream: presentation events do not consume Utility AI RNG.
export class RareEvents {
  constructor(seed){
    this.rng=makeRng((seed^0x7f4a7c15)>>>0);
    this.next=this.rng.range(120,240);
    this.active=null;
    this.lastMeal=-Infinity;
    this.lastState=null;
    this.cooldowns={};
  }
  eligible(p){
    const c=p.ctx;
    if(!c||c.quiet||c.grab||c.pointerDown||c.hovered||p.mode!=='ground'||
       p.dailyCue||p.brain.stress>.3||!p.safeRest())return [];
    if(p.asleep)return p.state==='sleep'&&p.stateTime>=20?['dream']:[];
    if(!['idle','sit'].includes(p.state)||p.stateTime<1||
       !['idle','sit'].includes(p.script?.name)||p.needs.energy<.25)return [];
    const choices=p.state==='sit'?['scratch']:['sneeze'];
    if(p.state==='idle'&&p.time-this.lastMeal<25)choices.push('hiccup');
    if(p.state==='sit'&&p.persona.playfulness>.6&&p.brain.joy>.55&&p.needs.energy>.45)choices.push('mandarin');
    return choices;
  }
  tick(p){
    if(this.lastState==='eat'&&p.state!=='eat'&&p.brain.hunger<.25)this.lastMeal=p.time;
    this.lastState=p.state;
    const eligible=this.eligible(p);
    if(this.active){
      if(p.time>=this.active.until||p.stateSerial!==this.active.serial||
         !eligible.includes(this.active.name))this.active=null;
      return;
    }
    if(p.time<this.next||!eligible.length)return;
    const choices=eligible.filter(n=>(this.cooldowns[n]??0)<=p.time);
    if(!choices.length)return;
    const name=this.rng.pick(choices);
    this.active={name,serial:p.stateSerial,until:p.time+DURATIONS[name]};
    this.cooldowns[name]=p.time+(name==='mandarin'?1200:600);
    this.next=p.time+this.rng.range(180,420);
  }
  get cue(){return this.active?'rare_'+this.active.name:null;}
}
