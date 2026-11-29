// Visual Final 1: the four rows of the reviewed concept, normalized to
// the shared 64px canvas. No procedural joints or synthetic limb poses.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {readSheet,scalePose} from './polish-art.js';

const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readFinal1Frames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'final1-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==24*2048||createHash('sha256').update(raw).digest('hex')!=='e6843a50bc1532a901192d72178274e03b31dff8adcdbed056c4301882832093')
    throw Error('visual final 1 pixel checksum mismatch');
  return Array.from({length:24},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
// Preserve the standing silhouette, eyes, paws and muzzle while borrowing
// only the actual ear pixels from the next imported pose.
export function earPose(base,source){
  const p=new PNG({width:64,height:64});
  base.data.copy(p.data);
  PNG.bitblt(source,p,28,0,17,41,28,0);
  return p;
}
// The source has a darker dominant fur shade than RC2. Move the fur
// ramp up one palette step, leaving the outline and inner ear untouched.
export function matchFur(p){
  const dst=new PNG({width:64,height:64});
  p.data.copy(dst.data);
  for(let i=0;i<dst.data.length;i+=4){
    for(let j=3;j<=8;j++)if(p.data.subarray(i,i+4).equals(palette[j])){
      palette[j+1].copy(dst.data,i);break;
    }
  }
  return dst;
}
const t=(indices,fps,next)=>({indices,animation:{frames:indices.length,fps,loop:false,...(next?{next}:{})}});
export const final1Tracks={
  rare_scratch:t([0,1,2,3,4,0],5),
  rare_dream:t([6,7,8,9,10,6],4),
  rest_ears:t([12,13,14,15,16,12],6,'idle'),
  // Down, rest with eyes open for two seconds, then get back up.
  // This presentation cue never makes the simulation sleep.
  rest_relax:t([18,19,20,21,22,23,23,23,23,23,23,23,23,22,21,20,19,18],4,'idle'),
};
export function applyFinal1Art(out,manifest){
  const frames=readFinal1Frames();
  const idle=readSheet(out,'rest_breathe',manifest)[0],
    seat=readSheet(out,'sit',manifest)[0],sleep=readSheet(out,'sleep',manifest)[0];
  for(const [name,{indices,animation}] of Object.entries(final1Tracks)){
    const p=new PNG({width:64*indices.length,height:64});
    indices.forEach((f,i)=>{
      let pose=matchFur(name==='rest_ears'?scalePose(earPose(frames[12],frames[f]),.96):scalePose(frames[f],.94));
      if(i===0||i===indices.length-1)
        pose={rare_scratch:seat,rare_dream:sleep,rest_relax:idle}[name]??pose;
      PNG.bitblt(pose,p,0,0,64,64,64*i,0);
    });
    fs.writeFileSync(path.join(out,name+'.png'),PNG.sync.write(p));
    manifest.animations[name]={...animation};
  }
  manifest.animations.idle={variants:{rest_breathe:10,rest_blink:2,rest_ears:1}};
  manifest.visualFinal1=true;
}
