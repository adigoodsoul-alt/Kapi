// Bounded aggregate memory. No event log or wall-clock timestamps.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const needsFor={play:'boredom',wander:'boredom',explore:'curiosity',groom:'stress',bath:'stress',butterfly:'curiosity',mandarin:'joy'};
const activities=['play','wander','explore','groom','bath','butterfly','mandarin'];
const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)?clamp(v,min,max):0;
export function normalizeHabits(raw){
  const bins=Array.from({length:6},(_,i)=>{
    const b=raw?.bins?.[i];
    const total=finite(b?.total,0,121);
    return {total,active:finite(b?.active,0,total)};
  });
  const rewards={};
  for(const name of activities){
    const r=raw?.rewards?.[name];
    const count=finite(r?.count,0,30);
    if(count>0)rewards[name]={count,mean:finite(r?.mean,-1,1)};
  }
  return {bins,rewards};
}
export class Habits {
  constructor(raw){
    const memory=normalizeHabits(raw);
    this.bins=memory.bins;
    this.sampleTime=0;
    this.decayTime=0;
    this.rewards=memory.rewards;
  }
  snapshot(){return normalizeHabits(this);}
  bin(hour){return this.bins[Math.floor(((hour%24+24)%24)/4)]}
  observe(c,dt){
    if(c.quiet||!Number.isFinite(c.hour)||!Number.isFinite(dt)||dt<=0)return;
    this.decayTime+=dt;
    if(this.decayTime>=600){
      this.decayTime-=600;
      for(const b of this.bins){b.total*=.98;b.active*=.98;}
      for(const r of Object.values(this.rewards))r.count*=.98;
    }
    this.sampleTime+=dt;
    if(this.sampleTime<30)return;
    this.sampleTime-=30;
    const b=this.bin(c.hour);
    if(b.total>=120){b.total*=.98;b.active*=.98;}
    b.total++;
    if(c.idleSec<60)b.active++;
  }
  alertAdjustment(hour){
    if(!Number.isFinite(hour))return 0;
    const b=this.bin(hour);
    if(b.total<10||this.bins.filter(x=>x.total>=10).length<2)return 0;
    const other=this.bins.filter(x=>x!==b);
    const n=other.reduce((s,x)=>s+x.total,0);
    const a=other.reduce((s,x)=>s+x.active,0);
    return clamp((b.active/b.total-a/n)*.06,-.06,.06);
  }
  measure(name,p){
    const k=Object.hasOwn(needsFor,name)?needsFor[name]:null;
    return k==='stress'?p.brain.stress:k==='joy'?1-p.brain.joy:k?p.needs[k]:null;
  }
  complete(name,before,p){
    const after=this.measure(name,p);
    if(before===null||before===undefined||after===null)return;
    this.learn(name,(before-after)/.12);
  }
  learn(name,value){
    if(!activities.includes(name)||!Number.isFinite(value))return;
    const reward=clamp(value,-1,1);
    const r=this.rewards[name]??={count:0,mean:0};
    r.count=Math.min(30,r.count+1);
    r.mean+=(reward-r.mean)/Math.max(1,r.count);
  }
  bias(name){
    const r=this.rewards[name];
    return r&&r.count>=5?clamp(r.mean*.06,-.06,.06):0;
  }
}
