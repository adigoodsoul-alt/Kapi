// Session-only reinforcement of a small, explicit graph of safe transitions.
// No event history, raw input, or unbounded action vocabulary.
const allowed={
  play:['sit','groom'], explore:['sit','wander'],
  eat:['sit','groom','wander'], groom:['sit','wander','play'],
};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function learn(r,value){
  r.count=Math.min(20,r.count+1);
  r.mean+=(clamp(value,-1,1)-r.mean)/Math.max(1,r.count);
}
export class Continuity {
  constructor(){
    this.previous=null;
    this.pairs=Object.create(null);
    this.company={count:0,mean:0};
    this.elapsed=0;
  }
  clear(){this.previous=null;}
  observe(dt,quiet){
    if(quiet){this.clear();return;}
    this.elapsed+=dt;
    if(this.elapsed>=600){
      this.elapsed-=600;
      for(const r of Object.values(this.pairs))r.count*=.97;
      this.company.count*=.97;
    }
  }
  take(time){
    const name=this.previous&&time-this.previous.time<=30?this.previous.name:null;
    this.clear();return name;
  }
  bias(name,time){
    const p=this.previous;
    if(!p||time-p.time>30||!allowed[p.name]?.includes(name))return 0;
    const r=this.pairs[p.name+':'+name];
    return r&&r.count>=4?clamp(r.mean*.08,-.08,.08):0;
  }
  measure(name,p){
    switch(name){
      case 'sit':return p.needs.energy;
      case 'groom':return -p.brain.stress;
      case 'wander':case 'play':return -p.needs.boredom;
      default:return null;
    }
  }
  finish(name,previous,reward,time){
    if(typeof previous==='string'&&Object.hasOwn(allowed,previous)&&allowed[previous].includes(name)&&Number.isFinite(reward)){
      const key=previous+':'+name;
      learn(this.pairs[key]??={count:0,mean:0},reward);
    }
    this.previous=Object.hasOwn(allowed,name)?{name,time}:null;
  }
  learnCompany(value){if(Number.isFinite(value))learn(this.company,value);}
  companyDuration(){return this.company.count>=4?8+2*this.company.mean:8;}
}
