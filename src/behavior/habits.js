// Session-only, bounded aggregates. No event log or wall-clock timestamps.
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const needsFor={play:'boredom',wander:'boredom',explore:'curiosity',groom:'stress'};
export class Habits {
  constructor(){
    this.bins=Array.from({length:6},()=>({total:0,active:0}));
    this.sampleTime=0;
    this.rewards={};
  }
  bin(hour){return this.bins[Math.floor(((hour%24+24)%24)/4)]}
  observe(c,dt){
    if(c.quiet||!Number.isFinite(c.hour))return;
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
    const k=needsFor[name];
    return k==='stress'?p.brain.stress:k?p.needs[k]:null;
  }
  complete(name,before,p){
    const after=this.measure(name,p);
    if(before===null||before===undefined||after===null)return;
    const reward=clamp((before-after)/.12,-1,1);
    const r=this.rewards[name]??={count:0,mean:0};
    r.count=Math.min(30,r.count+1);
    r.mean+=(reward-r.mean)/r.count;
  }
  bias(name){
    const r=this.rewards[name];
    return r&&r.count>=5?clamp(r.mean*.06,-.06,.06):0;
  }
}
