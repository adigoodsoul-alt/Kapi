// Frame-local measurements, evaluated once per sprite reload, never per
// render tick. Keep the opaque rectangle independent of attachment points.
export function measureFrame(data,w,h,attachments=false){
  const opaque=(x,y)=>data[(y*w+x)*4+3]>=16;
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(!opaque(x,y))continue;
    x0=Math.min(x0,x);y0=Math.min(y0,y);
    x1=Math.max(x1,x);y1=Math.max(y1,y);
  }
  if(x1<0)return {x:0,y:0,w:0,h:0};
  const box={x:x0,y:y0,w:x1-x0+1,h:y1-y0+1};
  if(attachments){
    // The imported right-facing head occupies the front part of the
    // silhouette. Find the first opaque pixel at that actual column.
    const x=x0+Math.round((x1-x0)*.68);
    let y=y0;while(y<=y1&&!opaque(x,y))y++;
    if(y<=y1)box.head={x,y};
    box.muzzleX=x1;
  }
  return box;
}
export function previewGeometry(a,scale){
  // Room for a 2x 64px body, rising symbols, and a visible ground margin.
  const width=190,height=164,baseY=height-8;
  return {width,height,baseY,scale:a?Math.max(1,Math.min(scale,Math.floor(170/a.frameW),Math.floor((baseY-28)/a.frameH))):1};
}
