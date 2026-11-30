import {measureFrame} from './frame-geometry.js';
// Loading sprite sheets in a renderer process, plus the opaque box of each
// frame (used to decide whether the cursor is really on the pet).

export class SpriteBank {
  constructor() {
    this.set = null;
    this.images = new Map(); // file -> HTMLImageElement
    this.boxes = new Map();  // file -> [{x,y,w,h} per frame]
    this.envelopes=new Map();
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
          if(img.naturalWidth===a.width&&img.naturalHeight===a.height)images.set(a.file, img);
        } catch {
          images.set(a.file, null); // reported by the loader already
        }
      }));
    if (generation !== this.generation) return false;
    this.images = images;
    this.boxes = new Map();
    this.envelopes=new Map();
    this.set = set;
    for (const a of Object.values(set.animations)) if (a.file) {
      try{this.measure(a);}
      catch{this.images.set(a.file,null);}
    }
    return true;
  }

  image(anim) {
    return anim && anim.file ? this.images.get(anim.file) || null : null;
  }

  // Opaque bounds of every frame, in frame-local pixels.
  measure(anim) {
    const key=anim.file+':'+anim.frames;
    if (this.boxes.has(key)) return;
    const img = this.images.get(anim.file);
    if (!img) return;
    const c = document.createElement('canvas');
    c.width = anim.width; c.height = anim.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const boxes = [];
    for (let f = 0; f < anim.frames; f++) {
      const data = ctx.getImageData(f * anim.frameW, 0, anim.frameW, anim.frameH).data;
      boxes.push(measureFrame(data,anim.frameW,anim.frameH,this.set?.alignedProps===true));
    }
    this.boxes.set(key, boxes);
  }

  box(anim, frame) {
    const list = anim && anim.file ? this.boxes.get(anim.file+':'+anim.frames) : null;
    return list ? list[Math.min(frame, list.length - 1)] : null;
  }

  envelope(anim){
    if(!anim?.file)return null;
    const key=anim.file+':'+anim.frames;
    if(this.envelopes.has(key))return this.envelopes.get(key);
    const list=this.boxes.get(key);
    if(!list)return null;
    let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
    for(const box of list)if(box.w&&box.h){
      l=Math.min(l,box.x);t=Math.min(t,box.y);r=Math.max(r,box.x+box.w);b=Math.max(b,box.y+box.h);
    }
    const envelope=Number.isFinite(l)?{x:l,y:t,w:r-l,h:b-t}:null;
    this.envelopes.set(key,envelope);
    return envelope;
  }

  // Frame size of the animation that best describes the pet's body.
  bodySize(scale) {
    // The final pack no longer carries the legacy 44x26 idle sheet.
    // Keep the same physical body even though all art is on a 64px canvas.
    if(this.set?.visualFinal4)return {w:44*scale,h:26*scale};
    const a = this.set?.animations?.idle_calm || this.set?.animations?.walk
      || Object.values(this.set?.animations || {}).find(x => x.file);
    return a ? { w: a.frameW * scale, h: a.frameH * scale } : { w: 60 * scale, h: 33 * scale };
  }
}
