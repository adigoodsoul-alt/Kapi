// Authored pickup and suspended pose. No rotation/stretch of the old sheet.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {readSheet} from './polish-art.js';

const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readLiftFrames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'lift-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==9*2048||createHash('sha256').update(raw).digest('hex')!=='6fa9ab8e78ae52c16b56da20aa8c8ff56ac35313000644a0adf6d223f74616f6')
    throw Error('lift pixel checksum mismatch');
  return Array.from({length:9},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
export function applyLiftArt(out,manifest){
  const f=readLiftFrames(),idle=readSheet(out,'rest_breathe',manifest)[0];
  // Exact standing endpoint, then actual drawn intermediate poses.
  // Hold has a common head height and never restarts the pickup.
  const tracks={
    dragged:{poses:[idle,...f.slice(1,7)],fps:14,loop:false,next:'dragged_hold'},
    dragged_hold:{poses:[f[6],f[7],f[8],f[7]],fps:3,loop:true},
  };
  for(const [name,{poses,...a}] of Object.entries(tracks)){
    const sheet=new PNG({width:64*poses.length,height:64});
    poses.forEach((p,i)=>PNG.bitblt(p,sheet,0,0,64,64,i*64,0));
    fs.writeFileSync(path.join(out,name+'.png'),PNG.sync.write(sheet));
    manifest.animations[name]={frames:poses.length,...a};
  }
}
