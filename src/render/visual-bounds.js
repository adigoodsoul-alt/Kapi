// Rendering correction only. The physical feet anchor and shelf are unchanged.
const clamp=(v,l,r)=>Math.max(l,Math.min(r,v));
function intersect(a,b){
  const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y),r=Math.min(a.x+a.w,b.x+b.w),t=Math.min(a.y+a.h,b.y+b.h);
  return r>x&&t>y?{x,y,w:r-x,h:t-y}:null;
}
// A rectangle may span touching monitors: do not snap at a shared seam.
export function covered(rect,areas){
  const clips=areas.map(a=>intersect(rect,a)).filter(Boolean);
  const xs=[rect.x,rect.x+rect.w,...clips.flatMap(a=>[a.x,a.x+a.w])].sort((a,b)=>a-b);
  for(let i=1;i<xs.length;i++){
    if(xs[i]===xs[i-1])continue;
    const segments=clips.filter(a=>a.x<=xs[i-1]&&a.x+a.w>=xs[i])
      .sort((a,b)=>a.y-b.y);
    let y=rect.y;
    for(const a of segments){if(a.y>y)break;y=Math.max(y,a.y+a.h);}
    if(y<rect.y+rect.h)return false;
  }
  return true;
}
export function fitRect(rect,areas,limit=Infinity){
  if(!areas.length||covered(rect,areas))return {dx:0,dy:0};
  let best=null;
  for(const a of areas){
    if(rect.w>a.w||rect.h>a.h)continue;
    const dx=clamp(rect.x,a.x,a.x+a.w-rect.w)-rect.x;
    const dy=clamp(rect.y,a.y,a.y+a.h-rect.h)-rect.y;
    const distance=Math.hypot(dx,dy);
    if(distance<=limit&&(!best||distance<best.distance))best={dx,dy,distance};
  }
  return best?{dx:best.dx,dy:best.dy}:{dx:0,dy:0};
}
export function bodyRect(anim,box,x,y,facing,scale){
  const w=anim.frameW*scale,h=anim.frameH*scale;
  return {x:x-Math.round(w/2)+(facing<0?anim.frameW-box.x-box.w:box.x)*scale,
    y:y-h+box.y*scale,w:box.w*scale,h:box.h*scale};
}
export function propRect(prop,x,y,facing,scale){
  const w=Math.max(...prop.rows.map(r=>r.length))*scale,h=prop.rows.length*scale;
  if(Number.isFinite(prop.worldX)&&Number.isFinite(prop.worldY))
    return {x:Math.round(prop.worldX-w/2),y:Math.round(prop.worldY),w,h};
  return {x:x+(facing<0?-prop.x*scale-w:prop.x*scale),y:y+prop.y*scale,w,h};
}
export function fitPresentation(anim,box,x,y,facing,scale,areas,held=false){
  if(!anim||!box?.w||!box.h)return {x,y};
  const rect=bodyRect(anim,box,x,y,facing,scale);
  // Keep the grab anchor exact during a drag. A pointer at the edge can
  // necessarily place part of the animal outside the screen.
  if(held)return {x,y};
  // Use the stable whole-track envelope, not the current animated frame.
  const shift=fitRect(rect,areas,64*scale);
  return {x:x+shift.dx,y:y+shift.dy};
}
export function fitLayer(prop,x,y,facing,scale,areas){
  if(!prop)return null;
  const r=propRect(prop,x,y,facing,scale);
  const {dx,dy}=fitRect(r,areas,32*scale);
  // Keep attached props attached whenever possible. Effects and objects
  // may move just enough to remain visible, without altering the hitbox.
  return dx||dy?{...prop,worldX:r.x+dx+r.w/2,worldY:r.y+dy,
    rows:facing<0&&!prop.upright&&!Number.isFinite(prop.worldX)?
      prop.rows.map(s=>s.padEnd(r.w/scale,'.').split('').reverse().join('')):prop.rows}:prop;
}
