// The world: turns raw sensor geometry into a map the pet can stand on.
// Coordinates are physical screen pixels, y grows downwards.
//
// A shelf is a horizontal segment the pet's anchor (bottom centre) can rest
// on: the bottom of each screen's work area, the visible part of a window's
// top edge, a row of desktop icons. Shelves are clipped so that the pet's
// body always fits inside the real screen area.

const EPS = 1;
// How far along the line of text she is willing to walk from the caret.
const CARET_SPAN = 320;

function intersect(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.w, b.x + b.w), bt = Math.min(a.y + a.h, b.y + b.h);
  return r > x && bt > y ? { x, y, w: r - x, h: bt - y } : null;
}

// Remove [a, b] from a list of disjoint intervals.
function subtract(segs, a, b) {
  const out = [];
  for (const [s, e] of segs) {
    if (b <= s || a >= e) { out.push([s, e]); continue; }
    if (a > s) out.push([s, a]);
    if (b < e) out.push([b, e]);
  }
  return out;
}

function mergeIntervals(list, gap = EPS) {
  const sorted = list.slice().sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1] + gap) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

export class World {
  constructor(body = { w: 180, h: 100 }) {
    this.body = body;
    this.areas = [];
    this.shelves = [];
    this.iconCount = 0;
  }

  // monitors: [{x,y,w,h, work:{x,y,w,h}}]; overlay: the real overlay window
  // rect; windows: top-most first; icons: icon image rects; caret: the text
  // cursor the user is writing at, {x, y, h, area}.
  update({ monitors, overlay, windows = [], icons = [], caret = null }) {
    this.areas = [];
    monitors.forEach((m, i) => {
      const area = overlay ? intersect(m, overlay) : { x: m.x, y: m.y, w: m.w, h: m.h };
      if (!area) return;
      const work = intersect(m.work || m, area) || area;
      this.areas.push({ ...area, work, id: i });
    });

    // Floors: bottom of each work area. Screens side by side with the same
    // work-area bottom give one continuous floor.
    const raw = [];
    const floors = this.areas
      .map(a => ({ kind: 'floor', x1: a.work.x, x2: a.work.x + a.work.w, y: a.work.y + a.work.h, ox: 0 }))
      .sort((p, q) => p.y - q.y || p.x1 - q.x1);
    for (const f of floors) {
      const last = raw[raw.length - 1];
      if (last && last.y === f.y && f.x1 <= last.x2 + EPS) last.x2 = Math.max(last.x2, f.x2);
      else raw.push({ ...f, src: `floor:${f.y}:${f.x1}` });
    }

    // Visible part of each window's top edge: windows above it in z-order
    // that cover the edge line hide that stretch.
    const covering = (k, y) => windows.slice(0, k).filter(o => o.y < y - 2 && o.y + o.h > y);
    windows.forEach((win, k) => {
      let segs = [[win.x, win.x + win.w]];
      for (const o of covering(k, win.y)) segs = subtract(segs, o.x, o.x + o.w);
      for (const [x1, x2] of segs) raw.push({ src: 'win:' + win.id, kind: 'window', x1, x2, y: win.y, ox: win.x });
    });

    // Icons live on the desktop, under every window.
    const iconTops = [];
    for (const ic of icons) {
      let segs = [[ic.x, ic.x + ic.w]];
      for (const o of covering(windows.length, ic.y)) segs = subtract(segs, o.x, o.x + o.w);
      for (const [x1, x2] of segs) iconTops.push({ x1, x2, y: ic.y, w: ic.w });
    }
    this.iconCount = iconTops.length;
    // Icons on one line with small gaps become one row the pet can walk.
    iconTops.sort((p, q) => p.y - q.y || p.x1 - q.x1);
    let row = null;
    for (const t of iconTops) {
      if (row && Math.abs(t.y - row.y) <= 2 && t.x1 - row.x2 <= Math.max(24, t.w * 0.8)) {
        row.x2 = Math.max(row.x2, t.x2);
      } else {
        row = { src: 'icons:' + Math.round(t.y), kind: 'icon', x1: t.x1, x2: t.x2, y: t.y, ox: 0 };
        raw.push(row);
      }
    }

    // The line being typed on is a shelf too: she can walk along it, right
    // over the text. It belongs to the foreground window, so nothing covers
    // it; it disappears as soon as the caret does, and then she falls off.
    if (caret) {
      const span = caret.span || CARET_SPAN;
      let x1 = caret.x - span, x2 = caret.x + span;
      if (caret.area) {
        x1 = Math.max(x1, caret.area.x);
        x2 = Math.min(x2, caret.area.x + caret.area.w);
      }
      if (x2 - x1 > 40) raw.push({ src: 'caret', kind: 'caret', x1, x2, y: caret.y + (caret.h || 0), ox: 0 });
    }

    this.shelves = [];
    for (const s of raw) {
      for (const [a, b] of this.validX(s.y)) {
        const x1 = Math.max(s.x1, a), x2 = Math.min(s.x2, b);
        if (x2 >= x1) this.shelves.push({ ...s, x1, x2 });
      }
    }
  }

  // Anchor x-intervals at which the whole body [x±w/2] x [y-h, y] lies
  // inside the screens. Screens side by side at the same height join up.
  validX(y) {
    const { w, h } = this.body;
    const cover = this.areas
      .filter(a => a.y <= y - h + EPS && a.y + a.h >= y - EPS)
      .map(a => [a.x, a.x + a.w]);
    return mergeIntervals(cover)
      .map(([a, b]) => [a + w / 2, b - w / 2])
      .filter(([a, b]) => b >= a);
  }

  inBounds(x, y, tol = 1) {
    return this.validX(y).some(([a, b]) => x >= a - tol && x <= b + tol);
  }

  // Nearest position where the body fits.
  clamp(x, y) {
    let best = null, bestD = Infinity;
    for (const a of this.areas) {
      const cy = Math.min(Math.max(y, a.y + Math.min(this.body.h, a.h)), a.y + a.h);
      const cands = this.validX(cy);
      // A screen narrower than the pet: centre it, nothing better exists.
      const list = cands.length ? cands : [[a.x + a.w / 2, a.x + a.w / 2]];
      for (const [p, q] of list) {
        const cx = Math.min(Math.max(x, p), q);
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d < bestD) { bestD = d; best = { x: cx, y: cy }; }
      }
    }
    return best || { x, y };
  }

  findSupport(src, x, tol = 2) {
    let best = null, bestD = Infinity;
    for (const s of this.shelves) {
      if (s.src !== src) continue;
      const d = x < s.x1 ? s.x1 - x : x > s.x2 ? x - s.x2 : 0;
      if (d <= tol && d < bestD) { best = s; bestD = d; }
    }
    return best;
  }

  // First shelf crossed when moving down from y0 to y1 at x.
  landing(x, y0, y1) {
    let best = null;
    for (const s of this.shelves) {
      if (x < s.x1 || x > s.x2) continue;
      if (s.y < y0 - EPS || s.y > y1) continue;
      if (!best || s.y < best.y) best = s;
    }
    return best;
  }

  floors() {
    return this.shelves.filter(s => s.kind === 'floor');
  }

  // Shelves above the current one that can be reached by climbing straight
  // up: they must overlap the current shelf horizontally, and the column
  // between them must stay on screen.
  climbTargets(from, x, maxRise) {
    const out = [];
    for (const s of this.shelves) {
      if (s === from || s.src === from.src) continue;
      const rise = from.y - s.y;
      if (rise < 30 || rise > maxRise) continue;
      const a = Math.max(s.x1, from.x1), b = Math.min(s.x2, from.x2);
      if (b < a) continue;
      const climbX = Math.min(Math.max(x, a), b);
      let ok = true;
      for (let y = from.y; y > s.y && ok; y -= this.body.h / 2) ok = this.inBounds(climbX, y);
      if (ok) out.push({ shelf: s, climbX, rise, dist: Math.abs(climbX - x) });
    }
    return out;
  }

  // Shelves she could land on in one leap: within `up` above (or below) the
  // current one and within `run` sideways.
  jumpTargets(from, x, up, run) {
    const out = [];
    for (const s of this.shelves) {
      if (s.src === from.src || s.x2 - s.x1 < 8) continue;
      const rise = from.y - s.y;
      if (rise > up || rise < -up) continue;
      const landX = Math.min(Math.max(x, s.x1 + 4), s.x2 - 4);
      const dist = Math.abs(landX - x);
      if (dist > run || dist < 24) continue;
      out.push({ shelf: s, x: landX, y: s.y, rise, dist });
    }
    return out;
  }

  nearestIcon(x, y) {
    let best = null, bestD = Infinity;
    for (const s of this.shelves) {
      if (s.kind !== 'icon') continue;
      const cx = Math.min(Math.max(x, s.x1), s.x2);
      const d = Math.hypot(cx - x, s.y - y);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }
}
