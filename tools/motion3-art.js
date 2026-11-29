// Pixel articulation studies: separate torso, head, near/far limbs.
// The approved canonical head and coat are reused without rotating the body.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
import {motionAnimations} from './motion-art.js';
import {restAnimations} from './rest-art.js';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const master=path.join(root,'art-src/master-v2');
export const motion3Dir=path.join(master,'motion3');
const pal=JSON.parse(fs.readFileSync(path.join(master,'master-spec.json'),'utf8')).palette
  .map(c=>Buffer.from(c.slice(1)+'ff','hex'));
// Load only while generating, so master-art --restore still works if
// the approved PNGs are missing and need to be reconstructed first.
let idle;
const empty=()=>new PNG({width:64,height:64});
function sourceFrame(name,i=0){
  const png=PNG.sync.read(fs.readFileSync(path.join(master,name+'.png')));
  const p=empty();PNG.bitblt(png,p,i*64,0,64,64,0,0);return p;
}
function clone(p){const out=empty();p.data.copy(out.data);return out;}
const put=(p,x,y,c)=>{
  if(x>=0&&x<64&&y>=0&&y<64)pal[c].copy(p.data,(y*64+x)*4);
};
function copy(p,s,x,y,dx=0,dy=0){
  if(x+dx<0||x+dx>=64||y+dy<0||y+dy>=64)return;
  const i=(y*64+x)*4;
  if(s.data[i+3])s.data.copy(p.data,((y+dy)*64+x+dx)*4,i,i+4);
}
function polygon(p,points,color,outline=true){
  const inside=(x,y)=>{
    let b=false;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const [a,c]=points[i],[d,e]=points[j];
      if((c>y)!==(e>y)&&x<(d-a)*(y-c)/(e-c)+a)b=!b;
    }
    return b;
  };
  for(let y=1;y<63;y++)for(let x=1;x<63;x++){
    if(!inside(x+.5,y+.5))continue;
    const edge=!inside(x-.5,y+.5)||!inside(x+1.5,y+.5)||
      !inside(x+.5,y-.5)||!inside(x+.5,y+1.5);
    put(p,x,y,outline&&edge?0:color);
  }
}
// Draw a thick articulated limb as two segments, then a short rounded foot.
// Far limbs are darker and are drawn underneath the body.
function limb(p,points,far=false,r=3){
  const [hip,knee,foot]=points;
  function dist(x,y,a,b){
    const dx=b[0]-a[0],dy=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
  }
  for(let y=1;y<64;y++)for(let x=1;x<63;x++){
    const d=Math.min(dist(x,y,hip,knee),dist(x,y,knee,foot),
      dist(x,y,foot,[foot[0]+2,foot[1]]));
    if(d<=r)put(p,x,y,d>r-1&&y>hip[1]+1?0:far?3:y>foot[1]-1?4:6);
  }
}
function head(p,dx,dy){
  // Keep the original ears, eye and muzzle. The diagonal cut lies inside
  // the neck; the underlying torso closes it rather than exposing a seam.
  for(let y=34;y<=54;y++)for(let x=30;x<55;x++){
    if(x>=30+Math.max(0,y-43)*.65)copy(p,idle,x,y,dx,dy);
  }
}
function align(p){
  let bottom=-1;
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(p.data[(y*64+x)*4+3])bottom=y;
  const out=empty();
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)copy(out,p,x,y,0,63-bottom);
  return out;
}
// Side pose: torso/head translated by a few pixels, four independently
// posed legs. Coordinates are explicit hip/knee/foot key poses.
function side({body=0,headX=0,headY=0,rear,front,farRear,farFront,stretch=false}){
  const p=empty();
  const leg=(x,a,b,far)=>limb(p,[[x,53+body],a,b],far);
  leg(20,...farRear,true);leg(39,...farFront,true);
  for(let y=40;y<=58;y++)for(let x=9;x<40;x++){
    if(y>=57&&((x>=14&&x<=21)||(x>=32&&x<=39)))continue;
    copy(p,idle,x,y,0,body);
  }
  // Reclose the lower torso along the original belly.
  for(let x=21;x<32;x++)put(p,x,58+body,0);
  if(stretch){
    polygon(p,[[26,44+body],[38,44+body],[47,50+body],[45,55+body],
      [35,58+body],[25,57+body]],6);
  }
  head(p,headX,headY+body);
  leg(17,...rear,false);leg(35,...front,false);
  // Blend the near hip into the original coat rather than outlining an
  // artificial shoulder joint across the flank.
  for(let y=49;y<=54;y++)for(let x=14;x<39;x++){
    if(y<53||x<21||x>=32)copy(p,idle,x,y,0,body);
  }
  return align(p);
}
const pair=(k,f)=>[k,f];
const stance=(rearX,frontX,farRearX,farFrontX,b=0,lift=[0,0,0,0])=>side({
  body:b,rear:pair([18,56+b],[rearX,61-lift[0]]),front:pair([36,56+b],[frontX,61-lift[1]]),
  farRear:pair([22,56+b],[farRearX,60-lift[2]]),farFront:pair([40,56+b],[farFrontX,60-lift[3]])});
const airborne=(b,h,r,f,rr,ff)=>side({body:b,headY:h,
  rear:pair(r[0],r[1]),front:pair(f[0],f[1]),farRear:pair(rr[0],rr[1]),farFront:pair(ff[0],ff[1])});
// Vertical silhouette is redrawn rather than a rotated horizontal sprite.
// Head remains upright with the snout pointing toward the climbing edge.
function vertical(i){
  const p=empty(),s=[0,2,3,2,0,-1][i%6];
  limb(p,[[25,49],[29,55+s],[32,60+s]],true);
  limb(p,[[36,39],[44,36-s],[50,32-s]],true);
  polygon(p,[[30,27],[39,29],[43,37],[41,47],[35,55],[28,59],[20,59],
    [13,54],[11,47],[14,40],[19,34]],6);
  polygon(p,[[14,47],[19,43],[20,51],[27,56],[28,58],[20,58],[15,53]],4,false);
  polygon(p,[[15,41],[19,35],[27,30],[31,31],[25,34],[20,39]],7,false);
  head(p,-1,-21);
  limb(p,[[22,48],[25,53-s],[32,59-s]],false);
  limb(p,[[33,40],[43,37+s],[51,30+s]],false);
  return align(p);
}
const a=(r,f,rr,ff,b=0,h=0)=>airborne(b,h,r,f,rr,ff);
const stretching=(n)=>side({body:1,headX:n,headY:4,stretch:true,
  rear:pair([17,57],[15,61]),front:pair([40,58],[44+n,61]),
  farRear:pair([22,56],[22,60]),farFront:pair([42,57],[48+n,60])});
const held=(i)=>side({body:-3,headY:1,
  rear:pair([17,56],[16+[0,1,0,-1][i],61]),
  front:pair([36,56],[36+[0,-1,0,1][i],61]),
  farRear:pair([22,55],[23,59]),farFront:pair([40,55],[42,59])});
const fallPose=(i)=>side({body:-2,headY:1,
  rear:pair([16,56],[12+i,61]),front:pair([38,55],[42+i,61]),
  farRear:pair([22,54],[18+i,59]),farFront:pair([42,54],[47-i,59])});
// Small, readable facial variations on the approved body, not emoji
// overlays. Only selected in an otherwise unoccupied idle state.
function moodFrame(kind,i){
  const p=clone(idle);
  if(kind==='cheerful'){
    if(i===1||i===2){
      for(let y=39;y<=42;y++)for(let x=39;x<=42;x++)put(p,x,y,6);
      put(p,39,41,0);put(p,40,40,0);put(p,41,40,0);put(p,42,41,0);
    }
    if(i===2){put(p,47,51,2);put(p,48,50,2);}
  }else{
    // Rear ear lowers for a moment; open eye stays directed ahead.
    if(i===1||i===2){
      for(let x=33;x<=36;x++)p.data.fill(0,(34*64+x)*4,(34*64+x+1)*4);
      for(let x=33;x<=36;x++)put(p,x,35,0);
    }
    put(p,40,39,0);put(p,41,39,0);
    put(p,40,40,9);
    if(i===2)put(p,42,41,0);
  }
  return p;
}
export const motion3Animations={
  walk_motion:{frames:6,fps:9,loop:true,stride:24},
  ...motionAnimations,
  rest_wake:{...restAnimations.rest_wake},
  mood_cheerful:{frames:4,fps:3,loop:true},
  mood_cautious:{frames:4,fps:3,loop:true},
};
export function writeMotion3Sheets(destination=motion3Dir){
  idle=sourceFrame('canonical_idle');
  const push=a([[15,57],[10,61]],[[39,55],[44,58]],[[21,56],[17,60]],[[42,54],[48,56]],-2,-1);
  const tuck=a([[20,55],[25,56]],[[36,54],[32,57]],[[23,54],[27,56]],[[41,54],[37,56]],-3,-1);
  const reach=a([[18,56],[13,59]],[[39,56],[46,61]],[[22,55],[19,58]],[[42,55],[49,59]],-2,1);
  const crouch=stance(20,35,23,39,3);
  const soft=stance(15,39,22,43,2);
  const frames={
    walk_motion:[stance(14,40,25,34,0,[0,0,1,2]),stance(18,36,22,41,-1,[0,0,3,2]),
      stance(23,32,17,45,0,[0,0,2,0]),stance(25,34,14,40,0,[2,1,0,0]),
      stance(21,41,20,35,-1,[3,2,0,0]),stance(16,45,24,32,0,[1,0,0,0])],
    run:[push,reach,tuck,a([[20,54],[24,56]],[[38,55],[43,61]],[[22,54],[27,55]],[[40,54],[47,59]],-2),
      stance(12,46,22,38,-1),stance(11,38,18,46)],
    motion_crouch:[idle,soft,crouch],
    motion_rise:[push,reach,tuck,tuck],
    motion_apex:[tuck],
    motion_descent:[tuck,reach,fallPose(1),fallPose(2)],
    climb:Array.from({length:6},(_,i)=>vertical(i)),
    fall:[fallPose(0),fallPose(2),fallPose(3),fallPose(1)],
    motion_land:[crouch,soft,stance(17,35,24,40,1),idle],
    motion_land_heavy:[stance(14,40,23,45,4),crouch,soft,stance(17,35,24,40,1),idle],
    dragged:Array.from({length:4},(_,i)=>held(i)),
    motion_stretch:[idle,stretching(1),stretching(3),stretching(4),stretching(1),idle],
    rest_wake:[sourceFrame('rest/sleep'),sourceFrame('rest/sit'),soft,idle],
    mood_cheerful:[0,1,2,3].map(i=>moodFrame('cheerful',i)),
    mood_cautious:[0,1,2,3].map(i=>moodFrame('cautious',i)),
  };
  fs.mkdirSync(destination,{recursive:true});
  for(const [name,poses] of Object.entries(frames)){
    const sheet=new PNG({width:64*poses.length,height:64});
    poses.forEach((p,i)=>PNG.bitblt(p,sheet,0,0,64,64,i*64,0));
    fs.writeFileSync(path.join(destination,name+'.png'),PNG.sync.write(sheet));
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  writeMotion3Sheets();
  console.log('Motion 3: 15 sheets, 65 frames.');
}
