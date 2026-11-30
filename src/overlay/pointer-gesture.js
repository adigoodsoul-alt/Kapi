// Shared DOM/native gesture state. Physical cursor samples are authoritative
// for movement even when the transparent window loses mousemove delivery.
export class PointerGesture {
  constructor(){this.cancel();}
  cancel(){this.press=null;this.grab=null;}
  begin(point,now,anchor){
    if(this.press||!point||!anchor||
      ![point.x,point.y,now,anchor.x,anchor.y].every(Number.isFinite))return false;
    this.press={x:point.x,y:point.y,at:now,moved:false,
      offsetX:anchor.x-point.x,offsetY:anchor.y-point.y};
    return true;
  }
  update(point,now){
    if(!this.press||!point||![point.x,point.y,now].every(Number.isFinite))return null;
    const p=this.press;
    if(Math.hypot(point.x-p.x,point.y-p.y)>5||now-p.at>=250)p.moved=true;
    if(p.moved)this.grab={x:point.x,y:point.y,offsetX:p.offsetX,offsetY:p.offsetY};
    return this.grab;
  }
  release(point,now){
    if(!this.press)return null;
    if(point)this.update(point,now);
    const pat=!this.press.moved;
    this.cancel();
    return {pat};
  }
}
