// Authored seated turnaround, not a squeezed side silhouette.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {readSheet,scalePose} from './polish-art.js';
import {matchFur} from './final1-art.js';
const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readTurnFrames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'final3-turn-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==6*2048||createHash('sha256').update(raw).digest('hex')!=='837cd4aedd650f8800313dc4e3571de9c6fbb37f04033fb77856db007c9aa703')
    throw Error('turn pose checksum mismatch');
  return Array.from({length:6},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
export function mirrorPose(src){
  const p=new PNG({width:64,height:64});
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)
    src.data.copy(p.data,(y*64+63-x)*4,(y*64+x)*4,(y*64+x)*4+4);
  return p;
}
export function applyFinal3Art(out,manifest){
  const seat=readSheet(out,'sit',manifest)[0],raw=readTurnFrames();
  const frames=[seat,...raw.slice(1,5).map(p=>matchFur(scalePose(p,.88))),mirrorPose(seat)];
  const p=new PNG({width:64*frames.length,height:64});
  frames.forEach((f,i)=>PNG.bitblt(f,p,0,0,64,64,64*i,0));
  fs.writeFileSync(path.join(out,'turn_sit.png'),PNG.sync.write(p));
  manifest.animations.turn_sit={frames:6,fps:12,loop:false};
  manifest.visualFinal3=true;
}
