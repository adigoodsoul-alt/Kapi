// A renderer crash must not lead to an unlimited respawn loop.
export class RecoveryBudget {
  constructor({limit=3,windowMs=60000,now=()=>performance.now()}={}){
    Object.assign(this,{limit,windowMs,now});this.attempts=[];
  }
  take(){
    const now=this.now();
    this.attempts=this.attempts.filter(t=>now-t<this.windowMs);
    if(this.attempts.length>=this.limit)return false;
    this.attempts.push(now);return true;
  }
}
