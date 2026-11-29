// Registration pass on approved pixels only. Uniform nearest-neighbour
// scale per source family; no independent limb or head deformation.
import fs from 'node:fs';
import path from 'node:path';
import {PNG} from 'pngjs';

export function scalePose(src,factor){
  if(src.width!==64||src.height!==64||!Number.isFinite(factor)||factor<=0)
    throw Error('invalid pose scale');
  const dst=new PNG({width:64,height:64});
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const sx=Math.floor(32+(x+.5-32)/factor);
    const sy=Math.floor(64+(y+.5-64)/factor);
    if(sx<0||sx>=64||sy<0||sy>=64)continue;
    src.data.copy(dst.data,(y*64+x)*4,(sy*64+sx)*4,(sy*64+sx)*4+4);
  }
  return dst;
}
export function readSheet(out,name,manifest){
  const a=manifest.animations[name];
  const p=PNG.sync.read(fs.readFileSync(path.join(out,a.file??name+'.png')));
  if(p.width!==64*a.frames||p.height!==64)throw Error('not a 64px sheet: '+name);
  return Array.from({length:a.frames},(_,i)=>{
    const f=new PNG({width:64,height:64});PNG.bitblt(p,f,i*64,0,64,64,0,0);return f;
  });
}
function writeSheet(out,name,frames,manifest){
  const a=manifest.animations[name];
  if(frames.length!==a.frames)throw Error('unexpected frame count: '+name);
  const p=new PNG({width:64*frames.length,height:64});
  frames.forEach((f,i)=>PNG.bitblt(f,p,0,0,64,64,i*64,0));
  fs.writeFileSync(path.join(out,a.file??name+'.png'),PNG.sync.write(p));
}
export function applyPolishArt(out,manifest){
  const read=n=>readSheet(out,n,manifest),write=(n,f)=>writeSheet(out,n,f,manifest);
  const scale=(name,factor)=>read(name).map(p=>scalePose(p,factor));
  const breathe=scale('rest_breathe',1.18),idle=breathe[0];
  breathe[breathe.length-1]=idle;
  write('rest_breathe',breathe);
  const blink=scale('rest_blink',1.18);
  blink[0]=idle;blink[blink.length-1]=idle;
  write('rest_blink',blink);
  // The old ears row is actually seated, and changes the entire stance.
  // Keep the file for comparison but do not select it in standing idle.
  manifest.animations.idle={variants:{rest_breathe:10,rest_blink:2}};

  const sitting=read('sit'),seat=scalePose(sitting[0],1.16);
  sitting[0]=seat;sitting[sitting.length-1]=seat;
  write('sit',sitting);
  const down=scale('rest_sit_down',1.16);
  down[0]=idle;down[down.length-1]=seat;
  write('rest_sit_down',down);
  write('rest_stand_up',[...down].reverse());
  const sleep=read('sleep')[0];
  for(const [name,first] of [['rest_lie_idle',idle],['rest_lie_sit',seat]]){
    const frames=read(name);frames[0]=first;frames[frames.length-1]=sleep;
    write(name,frames);
  }
  for(const name of ['rest_wake','wake','wake_motion']){
    const frames=read(name);frames[0]=sleep;frames[frames.length-1]=idle;
    write(name,frames);
  }
  for(const name of ['motion_land','motion_land_heavy','motion_stretch']){
    const frames=read(name);frames[frames.length-1]=idle;
    if(name==='motion_stretch')frames[0]=idle;
    write(name,frames);
  }
  // Same source sheet, same factor; preserve pose timing and facial detail.
  for(const name of ['affection','alert','daily_delight'])write(name,scale(name,1.10));
  manifest.alignedProps=true;
}
