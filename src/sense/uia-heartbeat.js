// Preserve the 250ms activity check and active caret sampling, but avoid
// sending four identical null messages per second during long idle.
export class UiaHeartbeat {
  constructor(){this.idle=false;this.last=-Infinity;}
  shouldSend(active,now){
    const send=active||!this.idle||now-this.last>=1000;
    this.idle=!active;
    if(send)this.last=now;
    return send;
  }
}
