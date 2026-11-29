// Reproducible motion studies using the approved Master V2 body and palette.
// The original sheets are never overwritten.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';

const master=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
export const motionDir=path.join(master,'motion');
const read=(name,i=0)=>{
  const src=PNG.sync.read(fs.readFileSync(path.join(master,name+'.png')));
  const p=new PNG({width:64,height:64});
  PNG.bitblt(src,p,i*64,0,64,64,0,0);
  return p;
};
const empty=()=>new PNG({width:64,height:64});
const put=(out,x,y,p,sx,sy)=>{
  if(x<0||x>=64||y<0||y>=64||sx<0||sx>=64||sy<0||sy>=64)return;
  const i=(sy*64+sx)*4;
  if(p.data[i+3])p.data.copy(out.data,(y*64+x)*4,i,i+4);
};
// Whole-pixel silhouette deformation around the feet anchor. A lean
// tapers toward the feet; it does not translate the physical anchor.
function pose(p,{width=1,height=1,lean=0,lift=0}={}){
  const out=empty();
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const dy=63-y-lift;
    if(dy<0)continue;
    const sy=63-Math.round(dy/height);
    const sx=Math.round(32+(x-32-lean*dy/32)/width);
    put(out,x,y,p,sx,sy);
  }
  return out;
}
function upright(p,angle,lift=0){
  const out=empty(), c=Math.cos(angle),s=Math.sin(angle);
  // Rotate around the centre of the torso, then realign to the feet.
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const dx=x-32,dy=y-39;
    put(out,x,y,p,Math.round(32+c*dx+s*dy),Math.round(48-s*dx+c*dy));
  }
  let bottom=-1;
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(out.data[(y*64+x)*4+3])bottom=y;
  const aligned=empty();
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)put(aligned,x,y+63-bottom-lift,out,x,y);
  return aligned;
}
export const motionAnimations={
  run:{frames:6,fps:14,loop:true,stride:52},
  motion_crouch:{frames:3,fps:15,loop:false},
  motion_rise:{frames:4,fps:12,loop:false},
  motion_apex:{frames:1,fps:8,loop:false},
  motion_descent:{frames:4,fps:10,loop:false},
  climb:{frames:6,fps:8,loop:true,stride:24},
  fall:{frames:4,fps:8,loop:false},
  motion_land:{frames:4,fps:10,loop:false},
  motion_land_heavy:{frames:5,fps:8,loop:false},
  dragged:{frames:4,fps:5,loop:true},
  motion_stretch:{frames:6,fps:6,loop:false},
};
export function writeMotionSheets(){
  const idle=read('canonical_idle');
  const walk=Array.from({length:6},(_,i)=>read('walk_motion',i));
  const frames={
    run:walk.map((p,i)=>pose(p,{width:[1.12,1.08,1.02,1.12,1.08,1.02][i],height:[.92,1,1.06,.92,1,1.06][i],lean:2})),
    motion_crouch:[idle,pose(idle,{width:1.04,height:.91}),pose(idle,{width:1.09,height:.79})],
    motion_rise:[pose(walk[0],{width:1.07,height:1.04,lean:3}),pose(walk[1],{height:1.12,lean:4}),pose(walk[2],{height:1.08,lean:3}),pose(walk[3],{height:1.02,lean:2})],
    motion_apex:[pose(walk[3],{width:1.05,height:.96})],
    motion_descent:[pose(walk[3],{lean:-2,height:1.04}),pose(walk[4],{lean:-3,height:1.08}),pose(walk[5],{lean:-2,height:1.04}),idle],
    climb:walk.map((p,i)=>upright(p,-.85+(i%3-1)*.07)),
    fall:[pose(idle,{height:1.06,lean:-2}),pose(walk[1],{height:1.1,lean:-4}),pose(walk[2],{height:1.06,lean:-2}),pose(walk[3],{height:1.02})],
    motion_land:[pose(idle,{width:1.12,height:.78}),pose(idle,{width:1.06,height:.88}),pose(idle,{height:.97}),idle],
    motion_land_heavy:[pose(idle,{width:1.15,height:.68}),pose(idle,{width:1.12,height:.77}),pose(idle,{width:1.06,height:.88}),pose(idle,{height:.97}),idle],
    dragged:[upright(idle,-1.15),upright(walk[1],-1.11),upright(walk[2],-1.18),upright(idle,-1.15)],
    motion_stretch:[idle,pose(idle,{width:1.04,height:.92,lean:1}),pose(idle,{width:1.12,height:.8,lean:2}),pose(idle,{width:1.12,height:.8,lean:2}),pose(idle,{width:1.04,height:.92,lean:1}),idle],
  };
  fs.mkdirSync(motionDir,{recursive:true});
  for(const [name,poses] of Object.entries(frames)){
    const sheet=new PNG({width:64*poses.length,height:64});
    poses.forEach((p,i)=>PNG.bitblt(p,sheet,0,0,64,64,i*64,0));
    fs.writeFileSync(path.join(motionDir,name+'.png'),PNG.sync.write(sheet));
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  writeMotionSheets();
  console.log('Motion: 11 sheets, 47 frames.');
}
