// Only visible window edges are candidates. IDs are the world's opaque,
// in-session support references, never persisted or logged.
export class Novelty {
  constructor() {
    this.snapshot = null;
    this.visible = new Set();
    this.seen = new Map();
    this.fresh = new Map();
  }

  observe(shelves, now) {
    if (shelves === this.snapshot) return;
    const first = this.snapshot === null;
    this.snapshot = shelves;
    const current = new Set(shelves.filter(s => s.kind === 'window').map(s => s.src));
    for (const [src, until] of this.fresh) {
      if (!current.has(src) || until <= now) this.fresh.delete(src);
    }
    for (const src of current) {
      if (!first && !this.visible.has(src) && !this.seen.has(src)) {
        this.fresh.set(src, now + 90);
      }
      this.seen.set(src, now);
    }
    // Brief occlusion and moving windows are not new objects. Bound the
    // cache, and forget windows that have been absent for five minutes.
    for (const [src, last] of this.seen) {
      if (!current.has(src) && now - last >= 300) this.seen.delete(src);
    }
    if (this.seen.size > 256) {
      for (const [src] of this.seen) {
        if (this.seen.size <= 256) break;
        if (!current.has(src)) this.seen.delete(src);
      }
    }
    this.visible = current;
  }

  interest(src, now) {
    return Math.max(0, Math.min(1, ((this.fresh.get(src) ?? now) - now) / 90));
  }

  visit(src) { this.fresh.delete(src); }
}
