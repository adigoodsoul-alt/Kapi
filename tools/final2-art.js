// Visual Final 2: independent body tracks extracted from the six-row
// concept. Accessories are kept in the renderer, not in these sheets.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {matchFur} from './final1-art.js';
import {readSheet,scalePose} from './polish-art.js';

const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readFinal2Frames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'final2-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==36*2048||createHash('sha256').update(raw).digest('hex')!=='22a4989f79afe1623d7f034665fe9e8db44cf66ea55e42defc7c4815fe5d0c56')
    throw Error('visual final 2 pixel checksum mismatch');
  return Array.from({length:36},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
const t=(indices,fps,loop=false)=>({indices,animation:{frames:indices.length,fps,loop}});
// Negative indices are exact shared rest endpoints: -1 seat, -2 stand.
// The cheek-scratching poses in the bath row (2,3) are not used.
export const final2Tracks={
  living_bath:t([-1,1,4,0,4,-1],4,true),
  living_mandarin:t([-1,7,8,9,10,-1],5,true),
  living_butterfly:t([-2,13,14,15,16,-2],3,true),
  daily_sniff:t([-2,19,20,21,22,-2],6),
  drowsy:t([-1,25,26,27],4),
  daily_satisfied:t([-2,31,32,33,34,-2],6),
};
export function applyFinal2Art(out,manifest){
  const frames=readFinal2Frames().map(p=>matchFur(scalePose(p,.96)));
  const seat=readSheet(out,'sit',manifest)[0],idle=readSheet(out,'rest_breathe',manifest)[0];
  for(const [name,{indices,animation}] of Object.entries(final2Tracks)){
    const p=new PNG({width:64*indices.length,height:64});
    indices.forEach((f,i)=>PNG.bitblt(f===-1?seat:f===-2?idle:frames[f],p,0,0,64,64,64*i,0));
    fs.writeFileSync(path.join(out,name+'.png'),PNG.sync.write(p));
    manifest.animations[name]={...animation};
  }
  manifest.visualFinal2=true;
}
