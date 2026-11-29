// Bounded, read-only search over the same climb edges the physics uses.
// Each search node retains the actual arrival x: overlapping shelves alone
// are not enough to prove a route through a multi-monitor layout.
export function planClimbRoute(world, from, x, goals, { maxLegs = 3, maxNodes = 96 } = {}) {
  if (!from || !goals.size || maxLegs < 1) return null;
  const queue = [{ shelf: from, x, legs: [], seen: new Set([from.src]) }];
  for (let i = 0; i < queue.length && i < maxNodes; i++) {
    const node = queue[i];
    if (node.legs.length && goals.has(node.shelf.src)) return node.legs;
    if (node.legs.length >= maxLegs) continue;
    const edges = world.climbTargets(node.shelf, node.x, 750)
      .filter(e => e.shelf.kind !== 'caret' && e.shelf.x2 - e.shelf.x1 >= 30 &&
        e.dist <= 450 && !node.seen.has(e.shelf.src))
      .sort((a, b) => a.dist + a.rise - b.dist - b.rise);
    for (const edge of edges) {
      if (queue.length >= maxNodes) break;
      queue.push({ shelf: edge.shelf, x: edge.climbX,
        legs: [...node.legs, edge], seen: new Set([...node.seen, edge.shelf.src]) });
    }
  }
  return null;
}

// Keep only transient, coarse stability evidence. Moving/covered windows
// lose their stability immediately; no HWND or geometry is saved to disk.
export class TerrainMemory {
  constructor() {
    this.snapshot = null;
    this.entries = new Map();
  }

  observe(shelves, now) {
    if (shelves === this.snapshot) return;
    this.snapshot = shelves;
    const current = new Map();
    for (const s of shelves) {
      if (s.kind !== 'window') continue;
      const signature = (current.get(s.src) || '') + [s.x1, s.x2, s.y].join(':') + ';';
      current.set(s.src, signature);
    }
    const next = new Map();
    for (const [src, signature] of current) {
      const old = this.entries.get(src);
      next.set(src, { signature, since: old?.signature === signature ? old.since : now });
    }
    this.entries = next;
  }

  safeRest(shelf, body, now) {
    if (!shelf) return false;
    if (shelf.kind === 'floor') return true;
    const entry = this.entries.get(shelf.src);
    return shelf.kind === 'window' && shelf.x2 - shelf.x1 >= body.w * 1.5 &&
      !!entry && now - entry.since >= 20;
  }
}
