// A lost renderer mouseup must not leave the transparent window interactive.
// Allow normal mouseup delivery before cancelling an abandoned drag.
export class MouseCapture {
  constructor(grace = 200) {
    this.grace = grace;
    this.active = false;
    this.releasedAt = null;
    this.leftDown = null;
  }

  set(active) {
    this.active = active;
    this.releasedAt = null;
  }

  // Only a new physical press over an already interactive body can begin
  // a fallback gesture. Never acquire a button held before entering it.
  pressEdge(leftDown,canStart){
    const rising=this.leftDown===false&&leftDown;
    this.leftDown=leftDown;
    if(!rising||!canStart||this.active)return false;
    this.set(true);
    return true;
  }

  sample(leftDown, now) {
    if (!this.active) return false;
    if (leftDown) { this.releasedAt = null; return false; }
    this.releasedAt ??= now;
    if (now - this.releasedAt < this.grace) return false;
    this.set(false);
    return true;
  }
}
