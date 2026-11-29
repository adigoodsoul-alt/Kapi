// Fixed-step loop: the simulation always advances in 1/60 s steps, however
// often frames arrive. advance() returns the fraction of a step left over,
// which the renderer uses to interpolate between the last two steps.
export class FixedLoop {
  constructor(step, hz = 60) {
    this.step = step;
    this.dt = 1 / hz;
    this.acc = 0;
    this.steps = 0;
  }

  advance(elapsed) {
    // After a stall (sleep/hibernate, debugger) do not replay minutes of
    // simulation in one frame.
    this.acc += Math.min(Math.max(elapsed, 0), 0.5);
    while (this.acc >= this.dt) {
      this.step(this.dt);
      this.acc -= this.dt;
      this.steps++;
    }
    return this.acc / this.dt;
  }
}
