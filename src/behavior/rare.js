import {makeRng} from './rng.js';
const DURATIONS={sneeze:.7,scratch:1.2,hiccup:.8,dream:1.5,mandarin:2.4,butterfly:4,bath:6};
const SCENES={mandarin:[8,15],butterfly:[10,20],bath:[15,30]};
// Independent seeded stream: presentation events do not consume Utility AI RNG.
export class RareEvents {
  constructor(seed){
    this.rng=makeRng((seed^0x7f4a7c15)>>>0);
    this.next=this.rng.range(30,60);
    this.active=null;
    this.lastMeal=-Infinity;
    this.lastState=null;
    this.cooldowns={};
  }
  eligible(p){
    const c=p.ctx;
    if(!c||c.quiet||c.grab||c.pointerDown||c.hovered||c.gentleHand||p.mode!=='ground'||
       p.dailyCue||p.brain.stress>.3||!p.safeRest())return [];
    if(p.asleep)return p.state==='sleep'&&p.stateTime>=20?['dream']:[];
    const name=p.script?.name;
    const resting=['idle','sit','wander','watchCursor'].includes(name)||
      name==='explore'&&p.intentPhase==='lookout'||
      name==='returnToRest'&&['settle','relax'].includes(p.intentPhase);
    if(!['idle','sit'].includes(p.state)||p.stateTime<1||!resting||
       p.needs.energy<.25||p.brain.hunger>=.75)return [];
    const choices=p.state==='sit'?['scratch']:['sneeze'];
    if(p.state==='idle'&&p.time-this.lastMeal<25)choices.push('hiccup');
    if(p.state==='sit'&&p.brain.joy>=.45&&p.needs.energy>.4)choices.push('mandarin');
    const room=p.support?.kind==='floor'&&Math.min(p.x-p.support.x1,p.support.x2-p.x)>p.body.w;
    if(room&&p.state==='idle'&&p.needs.energy>.4&&!p.encounters?.object)choices.push('butterfly');
    if(room&&p.state==='sit'&&p.brain.hunger<.65)choices.push('bath');
    return choices;
  }
  tick(p,dt=0){
    if(this.lastState==='eat'&&p.state!=='eat'&&p.brain.hunger<.25)this.lastMeal=p.time;
    this.lastState=p.state;
    const eligible=this.eligible(p);
    if(this.active){
      if(p.stateSerial!==this.active.serial||
         p.support?.src!==this.active.src||
         !eligible.includes(this.active.name))this.active=null;
      else if(p.time>=this.active.until){
        p.habits?.complete(this.active.name,this.active.before,p);
        this.active=null;
      }
      else if(dt>0){
        if(this.active.name==='bath')p.brain.stress=Math.max(0,p.brain.stress-.018*dt);
        if(this.active.name==='butterfly')p.needs.curiosity=Math.max(0,p.needs.curiosity-.025*dt);
        if(this.active.name==='mandarin')p.brain.joy=Math.min(1,p.brain.joy+.025*dt);
      }
      return;
    }
    if(p.time<this.next||!eligible.length||p.micro?.active||p.encounters?.object)return;
    const choices=eligible.filter(n=>(this.cooldowns[n]??0)<=p.time);
    if(!choices.length)return;
    const trait={mandarin:p.persona.playfulness,butterfly:p.persona.curiosity,bath:p.persona.laziness};
    const weights=choices.map(name=>(1+5*(p.habits?.bias(name)??0))*
      (Object.hasOwn(trait,name) ? .5+1.5*(trait[name]??.5) : 1));
    let roll=this.rng.next()*weights.reduce((a,b)=>a+b,0);
    const name=choices.find((_,i)=>(roll-=weights[i])<0)??choices.at(-1);
    const duration=SCENES[name]?this.rng.range(...SCENES[name]):DURATIONS[name];
    this.active={name,serial:p.stateSerial,src:p.support?.src,started:p.time,until:p.time+duration,
      before:p.habits?.measure(name,p)};
    this.cooldowns[name]=p.time+(name==='dream'?900:
      Object.hasOwn(SCENES,name)?240:90);
    this.next=p.time+duration+this.rng.range(45,90);
  }
  get cue(){return this.active?'rare_'+this.active.name:null;}
}
