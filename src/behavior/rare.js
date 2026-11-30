import {makeRng} from './rng.js';
import {blockedReason} from './activity-stats.js';
const DURATIONS={sneeze:.7,scratch:1.2,hiccup:.8,dream:1.5,mandarin:2.4,butterfly:4,bath:6};
const SCENES={mandarin:[8,15],butterfly:[10,20],bath:[15,30]};
// Visual duration is independent of the total needs benefit.
const BENEFIT={mandarin:.075,butterfly:.10,bath:.09};
export const SCRATCH_INTERVAL=90;
// Independent seeded stream: presentation events do not consume Utility AI RNG.
export class RareEvents {
  constructor(seed){
    this.rng=makeRng((seed^0x7f4a7c15)>>>0);
    this.next=this.rng.range(30,60);
    this.active=null;
    this.lastMeal=-Infinity;
    this.lastState=null;
    this.cooldowns={};
    this.nextDiagnostic=0;
  }
  cancel(p){
    if(this.active)p.activityStats?.add('rare',this.active.name,'cancelled');
    this.active=null;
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
         !eligible.includes(this.active.name))this.cancel(p);
      else if(p.time>=this.active.until){
        p.habits?.complete(this.active.name,this.active.before,p);
        p.activityStats?.add('rare',this.active.name,'completed');
        this.active=null;
      }
      else if(dt>0){
        const a=this.active;
        const budget=BENEFIT[a.name]??0;
        // A bath gives immediate relief, but the longer visual ritual
        // cannot keep generating additional reward indefinitely.
        const rate=a.name==='bath'?.018:budget/Math.max(.001,a.until-a.started);
        const benefit=Math.max(0,Math.min(budget-(a.benefitSpent??0),rate*dt));
        a.benefitSpent=(a.benefitSpent??0)+benefit;
        if(a.name==='bath')p.brain.stress=Math.max(0,p.brain.stress-benefit);
        if(a.name==='butterfly')p.needs.curiosity=Math.max(0,p.needs.curiosity-benefit);
        if(a.name==='mandarin')p.brain.joy=Math.min(1,p.brain.joy+benefit);
      }
      return;
    }
    if(p.time<this.next)return;
    const report=reason=>{
      if(p.time<this.nextDiagnostic)return;
      this.nextDiagnostic=p.time+5;
      p.activityStats?.add('rare','scheduler',reason);
    };
    if(p.micro?.active||p.encounters?.object){report('occupied');return;}
    if(!eligible.length){report(blockedReason(p));return;}
    const choices=eligible.filter(n=>(this.cooldowns[n]??0)<=p.time);
    if(!choices.length){report('cooldown');return;}
    const trait={mandarin:p.persona.playfulness,butterfly:p.persona.curiosity,bath:p.persona.laziness};
    const weights=choices.map(name=>(1+5*(p.habits?.bias(name)??0))*
      (Object.hasOwn(trait,name) ? .5+1.5*(trait[name]??.5) : 1));
    let roll=this.rng.next()*weights.reduce((a,b)=>a+b,0);
    const name=choices.find((_,i)=>(roll-=weights[i])<0)??choices.at(-1);
    const duration=SCENES[name]?this.rng.range(...SCENES[name]):DURATIONS[name];
    this.active={name,serial:p.stateSerial,src:p.support?.src,started:p.time,until:p.time+duration,
      before:p.habits?.measure(name,p)};
    p.activityStats?.add('rare',name,'starts');
    this.cooldowns[name]=p.time+(name==='dream'?900:
      Object.hasOwn(SCENES,name)?240:SCRATCH_INTERVAL);
    this.next=p.time+duration+this.rng.range(45,90);
  }
  get cue(){return this.active?'rare_'+this.active.name:null;}
}
