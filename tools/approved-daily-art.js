// Cleaned silhouettes from the approved daily-life concept. No procedural
// limb construction. The source also contains rejected/unused key poses.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {readExpressiveFrames} from './expressive-art.js';

const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readApprovedDailyFrames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'daily-approved-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==42*2048||createHash('sha256').update(raw).digest('hex')!=='e43b8acd43d1bd42e8dedb0ba7525b2e02a6d71b42335c0e50606dbb3609d53d')
    throw Error('approved daily pixel checksum mismatch');
  return Array.from({length:42},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
const t=(indices,fps,loop=false,next)=>({indices,animation:{frames:indices.length,fps,loop,...(next?{next}:{})}});
// -1 denotes the previous approved seated pose, shared with both rest
// transitions. Preserve this exact endpoint, not an approximate redraw.
export const approvedDailyTracks={
  groom:t([0,1,2,3,4,5,6,0],6,true),
  dragged:t([8,9,10,11],5,true),
  play:t([12,13,16,15,12],6,true),
  play_roll:t([12,16,17,18,19,12],5),
  daily_yawn:t([28,29,30,30,32,33],6),
  rare_sneeze:t([20,21,22,24,24,25,20],10),
  rare_hiccup:t([20,22,24,20],5),
  daily_wary:t([34,35,36,35,34],5),
  rest_ears:t([34,35,39,40,34],6,false,'idle'),
  sit:t([-1,35,37,35,-1],2,true),
};
export function applyApprovedDailyArt(out,manifest){
  const frames=readApprovedDailyFrames(),sit=readExpressiveFrames()[23];
  for(const [name,{indices,animation}] of Object.entries(approvedDailyTracks)){
    const p=new PNG({width:indices.length*64,height:64});
    indices.forEach((f,i)=>PNG.bitblt(f===-1?sit:frames[f],p,0,0,64,64,64*i,0));
    fs.writeFileSync(path.join(out,name+'.png'),PNG.sync.write(p));
    manifest.animations[name]={...animation};
  }
  for(const name of ['living_mandarin','living_bath'])
    manifest.animations[name].frames=manifest.animations.sit.frames;
}
