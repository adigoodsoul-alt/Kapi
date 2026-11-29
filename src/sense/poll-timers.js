// Changing one polling interval must not postpone unrelated sensors.
export class PollTimers {
  constructor({start=setInterval,stop=clearInterval}={}){
    this.start=start;this.stop=stop;this.entries=new Map();
  }
  update(name,ms,callback){
    const old=this.entries.get(name);
    if(old?.ms===ms)return;
    if(old)this.stop(old.id);
    this.entries.set(name,{ms,id:this.start(callback,ms)});
  }
  clear(){
    for(const entry of this.entries.values())this.stop(entry.id);
    this.entries.clear();
  }
}
export function pollIntervals(rate,busy){
  const slow=rate==='sleep';
  return {cursor:slow?100:busy?16:60,windows:slow?1000:200,
    icons:slow?10000:3000,typing:slow?2000:150};
}
