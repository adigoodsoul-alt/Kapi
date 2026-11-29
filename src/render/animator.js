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
    this.serial = -1;
    this.group = null;      // group the current animation was picked from
    this.anim = null;       // resolved animation, null when missing
    this.missing = null;    // name to show on the placeholder
    this.t = 0;
    this.frame = 0;
    this.last = null;       // last variant played, to vary repeats
  }

  // Hot reload: keep playing the same state with the new sprites.
  apply(set) {
    this.set = set;
    if (this.state) this.enter(this.state);
  }

  update(state, serial, dt) {
    if (state !== this.state || serial !== this.serial) {
      this.state = state;
      this.serial = serial;
      this.enter(state);
    } else {
      this.advance(dt);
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
    const a = this.anim;
    if (!a) return;
    this.t += dt;
    const f = Math.floor(this.t * a.fps);
    if (f < a.frames) { this.frame = f; return; }

    if (a.loop) {
      // A looping variant is re-picked at the end of each cycle: that is
      // what keeps a long idle from looking like one short loop.
      if (this.group) { this.anim = this.pick(this.group); this.t = 0; this.frame = 0; return; }
      this.t %= a.frames / a.fps;
      this.frame = Math.floor(this.t * a.fps);
      return;
    }

    if (a.next) {
      const next = this.set?.animations?.[a.next];
      this.group = null;
      this.t = 0;
      this.frame = 0;
      if (!next) { this.anim = null; this.missing = a.next; return; }
      if (next.variants) { this.group = next; this.anim = this.pick(next); } else this.anim = next;
      return;
    }
    this.frame = a.frames - 1; // hold the last frame
  }
}
