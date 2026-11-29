// Draws the pet on the overlay canvas. Makes no decisions about behaviour:
// it is given a state's frame, a position and a direction.
//
// Only the rectangle the pet occupied last frame is cleared, so a full-screen
// transparent window costs almost nothing to keep up to date.

import {drawProp} from './props.js';
const PLACEHOLDER = { w: 60, h: 34 };
// The grab area is a little larger than the drawing: aiming at a walking
// capybara pixel-perfectly is no fun.
const GRAB_PAD = 12;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.dirty = null;
    this.origin = { x: 0, y: 0 };
  }

  resize(w, h) {
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
    this.dirty = null;
  }

  clear() {
    if (this.dirty) {
      const d = this.dirty;
      this.ctx.clearRect(d.x - 2, d.y - 2, d.w + 4, d.h + 4);
      this.dirty = null;
    }
  }

  clearAll() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.dirty = null;
  }

  // view: { anim, frame, missing }; x,y: anchor (feet centre) in screen px.
  // Returns the opaque box of what was drawn, in screen pixels.
  drawPet(view, x, y, facing, scale, bank, prop = null, encounter = null, effects = []) {
    const ctx = this.ctx;
    const sx = Math.round(x - this.origin.x), sy = Math.round(y - this.origin.y);
    const img = bank.image(view.anim);
    if (!view.anim || !img) return this.drawPlaceholder(view.missing || '?', sx, sy, scale);

    const a = view.anim;
    const w = a.frameW * scale, h = a.frameH * scale;
    const dx = sx - Math.round(w / 2), dy = sy - h;
    ctx.save();
    if (facing < 0) { ctx.translate(dx + w, dy); ctx.scale(-1, 1); } else ctx.translate(dx, dy);
    ctx.drawImage(img, view.frame * a.frameW, 0, a.frameW, a.frameH, 0, 0, w, h);
    ctx.restore();

    const box = bank.box(a, view.frame);
    const local = box && box.w
      ? { x: facing < 0 ? a.frameW - box.x - box.w : box.x, y: box.y, w: box.w, h: box.h }
      : { x: 0, y: 0, w: a.frameW, h: a.frameH };
    const rect = { x: dx + local.x * scale, y: dy + local.y * scale, w: local.w * scale, h: local.h * scale };
    this.dirty = { x: dx, y: dy, w, h };
    for(const item of [prop,encounter,...effects]){
      const layer=drawProp(ctx,item,sx,sy,facing,scale,this.origin);
      if(!layer)continue;
      const d=this.dirty,left=Math.min(d.x,layer.x),top=Math.min(d.y,layer.y);
      this.dirty={x:left,y:top,w:Math.max(d.x+d.w,layer.x+layer.w)-left,
        h:Math.max(d.y+d.h,layer.y+layer.h)-top};
    }
    return {
      x: rect.x + this.origin.x - GRAB_PAD, y: rect.y + this.origin.y - GRAB_PAD,
      w: rect.w + GRAB_PAD * 2, h: rect.h + GRAB_PAD * 2,
    };
  }

  // A missing animation is loud on purpose: pink hatching with the name.
  drawPlaceholder(name, sx, sy, scale) {
    const ctx = this.ctx;
    const w = PLACEHOLDER.w * scale, h = PLACEHOLDER.h * scale;
    const dx = sx - Math.round(w / 2), dy = sy - h;
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, w, h);
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 0, 170, 0.35)';
    ctx.fillRect(dx, dy, w, h);
    ctx.strokeStyle = 'rgba(255, 0, 170, 0.9)';
    ctx.lineWidth = 2;
    for (let i = -h; i < w; i += 12) {
      ctx.beginPath();
      ctx.moveTo(dx + i, dy + h);
      ctx.lineTo(dx + i + h, dy);
      ctx.stroke();
    }
    ctx.strokeRect(dx + 1, dy + 1, w - 2, h - 2);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(11, 5 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`нет анимации: ${name}`, dx + w / 2, dy + h / 2);
    ctx.restore();
    this.dirty = { x: dx, y: dy, w, h };
    return { x: dx + this.origin.x, y: dy + this.origin.y, w, h };
  }

  // Tray option "show shelves": what the world thinks it can stand on.
  drawWorld(world) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(-this.origin.x, -this.origin.y);
    for (const a of world.areas) {
      ctx.strokeStyle = 'rgba(0, 200, 255, 0.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(a.x + 1, a.y + 1, a.w - 2, a.h - 2);
    }
    const colours = { floor: '#35e08a', window: '#ffd24a', icon: '#ff7ad9', caret: '#7ad9ff' };
    for (const s of world.shelves) {
      ctx.strokeStyle = colours[s.kind] || '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y);
      ctx.lineTo(s.x2, s.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}
