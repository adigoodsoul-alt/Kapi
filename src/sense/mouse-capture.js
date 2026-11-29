// A lost renderer mouseup must not leave the transparent window interactive.
// Allow normal mouseup delivery before cancelling an abandoned drag.
export class MouseCapture {
  constructor(grace = 200) {
    this.grace = grace;
    this.active = false;
    this.releasedAt = null;
  }

  set(active) {
    this.active = active;
    this.releasedAt = null;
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
