// Recognize a deliberate back-and-forth stroke, not a stationary pointer,
// a single pass or motion caused by the pet itself. No input history on disk.
export class StrokeGesture {
  constructor() {
    this.reset();
    this.cooldownUntil = 0;
  }

  reset() {
    this.last = null;
    this.direction = 0;
    this.distance = 0;
    this.strokes = 0;
    this.started = 0;
    this.movedAt = 0;
  }

  sample(pet, c) {
    const now = pet.time, cur = c.cursor;
    const resting = pet.state === 'idle' || pet.state === 'sit' || pet.state === 'groom';
    const b=c.contactBox;
    const outside=cur&&(b?cur.x<b.x-8||cur.x>b.x+b.w+8||cur.y<b.y-8||cur.y>b.y+b.h+8:
      Math.abs(cur.x-pet.x)>pet.body.w*.6||Math.abs(cur.y-(pet.y-pet.body.h/2))>pet.body.h*.6);
    if (!cur || (!c.hovered&&!c.gentleHand) || c.pointerDown || c.grab || c.poke || c.click ||
        pet.mode !== 'ground' || pet.asleep || !resting ||
        outside ||
        cur.speed > 650 || now < this.cooldownUntil) {
      this.reset();
      return false;
    }
    // Measure real cursor displacement; duplicated sensor samples contribute zero.
    const unit = Math.max(30, b?.w??pet.body.w);
    if (!this.last || now - this.started > 4 || now - this.movedAt > 0.65) {
      this.reset();
      this.last = { x: cur.x, y: cur.y };
      this.started = this.movedAt = now;
      return false;
    }
    const dx = cur.x - this.last.x, dy = cur.y - this.last.y;
    if (Math.abs(dx) + Math.abs(dy) < 1) return false;
    this.last = { x: cur.x, y: cur.y };
    if (Math.abs(dy) > Math.abs(dx) * 1.5 || Math.abs(dx) > unit * 0.45) {
      this.reset();
      return false;
    }
    this.movedAt = now;
    const dir = Math.sign(dx);
    if (!dir) return false;
    if (this.direction && dir !== this.direction) {
      if (this.distance >= unit * 0.14) this.strokes++;
      else if (this.distance >= unit * 0.04) this.strokes = 0;
      this.distance = 0;
    }
    this.direction = dir;
    this.distance += Math.abs(dx);
    if (this.strokes >= 2 && this.distance >= unit * 0.14 && now - this.started >= 0.45) {
      this.reset();
      this.cooldownUntil = now + 12;
      return true;
    }
    return false;
  }
}

// A return is an edge, not a permanent state. It expires rather than waking
// a sleeping pet or queuing an interaction for an absent user.
export class Presence {
  constructor() {
    this.armed = false;
    this.until = -Infinity;
    this.cooldownUntil = 0;
  }

  sample(idle, now) {
    if (idle >= 300) {
      this.armed = true;
      this.until = -Infinity;
    } else if (idle < 3 && this.armed) {
      this.armed = false;
      if (now >= this.cooldownUntil) this.until = now + 20;
    } else if (idle >= 10) {
      this.until = -Infinity;
    }
  }

  ready(now) { return now < this.until && now >= this.cooldownUntil; }
  consume(now) {
    this.until = -Infinity;
    this.cooldownUntil = now + 300;
  }
}
