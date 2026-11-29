// The UIA worker can block inside another process. A missing heartbeat
// is different from a crash: terminate it before starting a replacement.
export class CaretWatchdog {
  constructor({ spawn, onSpot, log = console.log, now = () => performance.now(),
    timeout = 10000, retry = 5000 }) {
    Object.assign(this, { spawn, onSpot, log, now, timeout, retry });
    this.enabled = false;
    this.child = null;
    this.stopping = false;
    this.nextStart = 0;
    this.lastBeat = 0;
    this.heartbeats = 0;
    this.perf = null;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) {
      this.onSpot(null);
      this.stopChild();
    } else {
      this.nextStart = this.now();
      this.tick();
    }
  }

  stopChild() {
    if (!this.child || this.stopping) return;
    this.stopping = true;
    try { this.child.kill(); } catch (e) { this.log(String(e)); }
  }

  tick() {
    if (!this.enabled) return;
    const now = this.now();
    if (this.child) {
      if (!this.stopping && now - this.lastBeat >= this.timeout) {
        this.log('наблюдатель за набором: нет ответа — перезапуск');
        this.onSpot(null);
        this.stopChild();
      }
      return;
    }
    if (now < this.nextStart) return;
    let child;
    try { child = this.spawn(); }
    catch (e) {
      this.log(String(e));
      this.nextStart = now + this.retry;
      return;
    }
    this.child = child;
    this.perf=null;
    this.stopping = false;
    this.lastBeat = now;
    const finish = () => {
      if (this.child !== child) return;
      this.child = null;
      this.perf=null;
      this.stopping = false;
      this.nextStart = this.now() + this.retry;
      this.onSpot(null);
    };
    child.on('message', msg => {
      if (this.child !== child || this.stopping || !this.enabled) return;
      if (msg?.error) { this.log(`наблюдатель за набором: ${msg.error}`); return; }
      if (!msg || !Object.hasOwn(msg, 'spot')) return;
      this.lastBeat = this.now();
      this.heartbeats++;
      if(msg.perf&&['ms','cpuUs','rssMiB'].every(k=>Number.isFinite(msg.perf[k])&&msg.perf[k]>=0))
        this.perf={ms:msg.perf.ms,cpuUs:msg.perf.cpuUs,rssMiB:msg.perf.rssMiB,pid:child.pid};
      this.onSpot(msg.spot ?? null);
    });
    child.on('error', e => {
      this.log(String(e));
      if (!child.pid) finish();
    });
    child.on('exit', finish);
    child.on('close', finish);
  }
}
