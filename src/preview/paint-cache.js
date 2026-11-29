// Animation time is independent of visibility. Only pixels that need
// painting should reach Canvas; offscreen cards keep their last image.
export class PreviewPaintCache {
  constructor(){this.last=null;}
  needsPaint(visible,view,prop=null,effects=[]){
    if(!visible)return false;
    const key=JSON.stringify([view.anim?.name??null,view.frame,view.missing??null,view.previewFacing??1,
      prop?.key??null,effects.map(e=>e.key)]);
    if(key===this.last)return false;
    this.last=key;
    return true;
  }
}
