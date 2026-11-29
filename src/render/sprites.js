// Loading sprite sheets in a renderer process, plus the opaque box of each
// frame (used to decide whether the cursor is really on the pet).

export class SpriteBank {
  constructor() {
    this.set = null;
    this.images = new Map(); // file -> HTMLImageElement
    this.boxes = new Map();  // file -> [{x,y,w,h} per frame]
    this.generation = 0;
  }

  async apply(set, baseUrl, version) {
    const generation = ++this.generation;
    const images = new Map();
    const unique = new Map(Object.values(set.animations).filter(a => a.file).map(a => [a.file, a]));
    await Promise.all([...unique.values()].map(async a => {
        images.set(a.file, null);
        const img = new Image();
        img.src = `${baseUrl}/${encodeURIComponent(a.file)}?v=${version}`;
        try {
          await img.decode();
          images.set(a.file, img);
        } catch {
          images.set(a.file, null); // reported by the loader already
        }
      }));
    if (generation !== this.generation) return false;
    this.images = images;
    this.boxes = new Map();
    this.set = set;
    for (const a of Object.values(set.animations)) if (a.file) this.measure(a);
    return true;
  }

  image(anim) {
    return anim && anim.file ? this.images.get(anim.file) || null : null;
  }

  // Opaque bounds of every frame, in frame-local pixels.
  measure(anim) {
    if (this.boxes.has(anim.file)) return;
    const img = this.images.get(anim.file);
    if (!img) return;
    const c = document.createElement('canvas');
    c.width = anim.width; c.height = anim.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const boxes = [];
    for (let f = 0; f < anim.frames; f++) {
      const data = ctx.getImageData(f * anim.frameW, 0, anim.frameW, anim.frameH).data;
      let x0 = anim.frameW, y0 = anim.frameH, x1 = -1, y1 = -1;
      for (let y = 0; y < anim.frameH; y++) {
        for (let x = 0; x < anim.frameW; x++) {
          if (data[(y * anim.frameW + x) * 4 + 3] < 16) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      boxes.push(x1 < 0 ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
    this.boxes.set(anim.file, boxes);
  }

  box(anim, frame) {
    const list = anim && anim.file ? this.boxes.get(anim.file) : null;
    return list ? list[Math.min(frame, list.length - 1)] : null;
  }

  // Frame size of the animation that best describes the pet's body.
  bodySize(scale) {
    const a = this.set?.animations?.idle_calm || this.set?.animations?.walk
      || Object.values(this.set?.animations || {}).find(x => x.file);
    return a ? { w: a.frameW * scale, h: a.frameH * scale } : { w: 60 * scale, h: 33 * scale };
  }
}
