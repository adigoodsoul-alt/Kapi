// Turns "the pet is in state X" into "draw frame N of animation Y".
//
// Handles the two things the manifest promises: a state can be a group of
// variants picked at random with weights, and a non-looping animation can
// hand over to another one when it ends.

export class Animator {
  constructor(random = Math.random) {
    this.random = random;
    this.set = null;
    this.state = null;      // what the behaviour asked for
    this.hint = null;
    this.playing = null;
    this.serial = -1;
    this.group = null;      // group the current animation was picked from
    this.anim = null;       // resolved animation, null when missing
    this.missing = null;    // name to show on the placeholder
    this.t = 0;
    this.frame = 0;
    this.last = null;       // last variant played, to vary repeats
    this.available = () => true;
    this.transitioning = false;
  }

  // Hot reload: keep playing the same state with the new sprites.
  apply(set, available = () => true) {
    this.set = set;
    this.available = available;
    this.transitioning = false;
    if (this.state) {
      this.playing = this.resolve(this.state, this.hint);
      this.enter(this.playing);
    }
  }

  resolve(state, hint) {
    return hint && this.set?.animations?.[hint] ? hint : state;
  }

  update(state, serial, dt, hint = null, motion = null) {
    const playing = this.resolve(state, hint);
    this.hint = hint;
    if (state !== this.state || serial !== this.serial || playing !== this.playing) {
      const old = this.state;
      const key = old + ':' + state;
      const transition = this.set?.transitions?.[key];
      // Only start from a compatible resting track. An expression or
      // interrupted transition may have an entirely different silhouette.
      const compatible = this.playing === old && !this.transitioning;
      const use = old !== state && compatible && (playing === state || state === 'wake') &&
        transition && this.set.animations[transition] && this.available(this.set.animations[transition]);
      this.state = state;
      this.serial = serial;
      this.playing = playing;
      this.transitioning = !!use;
      this.enter(use ? transition : playing);
    } else {
      this.advance(dt);
    }
    const a=this.anim;
    if(a?.stride&&motion&&Number.isFinite(motion.distance)&&motion.distance>=0&&Number.isFinite(motion.scale)&&motion.scale>0){
      this.frame=Math.floor((motion.distance/(a.stride*motion.scale)%1)*a.frames+1e-9)%a.frames;
    }
    return this.current();
  }

  current() {
    return { anim: this.anim, frame: this.frame, missing: this.anim ? null : this.missing };
  }

  enter(name) {
    const a = this.set?.animations?.[name];
    this.group = null;
    this.t = 0;
    this.frame = 0;
    if (!a) { this.anim = null; this.missing = name; return; }
    if (a.variants) { this.group = a; this.anim = this.pick(a); } else this.anim = a;
    this.missing = this.anim ? null : name;
  }

  pick(group) {
    // The one just played counts for less, so variants actually alternate.
    const list = group.variants
      .map(v => ({ anim: this.set.animations[v.name], w: v.weight * (v.name === this.last ? 0.4 : 1) }))
      .filter(v => v.anim && !v.anim.variants);
    const total = list.reduce((s, v) => s + v.w, 0);
    if (!total) return null;
    let r = this.random() * total;
    for (const v of list) if ((r -= v.w) <= 0) { this.last = v.anim.name; return v.anim; }
    this.last = list[list.length - 1].anim.name;
    return list[list.length - 1].anim;
  }

  advance(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.t += dt;
    // Carry fractional time across animation boundaries. A cap protects
    // against a pathological user manifest (tiny durations/cyclic next).
    for (let transitions = 0; transitions < 64 && this.anim; transitions++) {
      const a = this.anim, duration = a.frames / a.fps;
      if (this.t < duration - 1e-10) {
        this.frame = Math.min(a.frames - 1, Math.floor(this.t * a.fps + 1e-9));
        return;
      }
      if (a.loop && !this.group) {
        this.t %= duration;
        if (this.t >= duration - 1e-10) this.t = 0;
        this.frame = Math.min(a.frames - 1, Math.floor(this.t * a.fps + 1e-9));
        return;
      }
      if (a.loop && this.group) {
        this.t = Math.max(0, this.t - duration);
        this.anim = this.pick(this.group);
        this.frame = 0;
      } else if (a.next) {
        const remainder = Math.max(0, this.t - duration);
        this.enter(a.next);
        this.transitioning = false;
        this.t = remainder;
      } else {
        this.t = duration;
        this.frame = a.frames - 1;
        return;
      }
    }
    this.t = 0;
    this.frame = 0;
  }
}

// The preview is a demonstration, not the live simulation: replay a
// one-shot after a short pause, even if it has no next animation.
export function previewPeriod(anim) {
  return anim && !anim.variants && !anim.loop ? anim.frames / anim.fps + 0.6 : Infinity;
}
