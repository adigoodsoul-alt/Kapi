// Imported poses from the second user-approved expression contact sheet.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readExpressiveFrames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'expressive-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==34*2048||createHash('sha256').update(raw).digest('hex')!=='2cb902f23a9377293401638c8617e1182390f2b0f426d97135230b6ffd8e13dc')
    throw Error('expressive pixels checksum mismatch');
  return Array.from({length:34},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
const range=(start,n)=>Array.from({length:n},(_,i)=>start+i);
const t=(indices,fps,loop=false,next)=>({indices,animation:{frames:indices.length,fps,loop,...(next?{next}:{})}});
export const expressiveTracks={
  scared_motion:t(range(0,6),8),
  scared:t(range(0,6),8),
  affection:t(range(6,6),5,true),
  daily_delight:t([6,7,10,11],5),
  alert:t(range(12,6),6),
  rest_sit_down:t(range(18,6),8,false,'sit'),
  rest_stand_up:t(range(18,6).reverse(),8,false,'idle'),
  sit:t([23],3,true),
  rest_breathe:t(range(24,6),3,true),
  rest_blink:t(range(30,4),8,false,'idle'),
  rest_ears:t([30],3,false,'idle'),
};
export function applyExpressiveArt(out,manifest){
  const frames=readExpressiveFrames();
  for(const [name,{indices,animation}] of Object.entries(expressiveTracks)){
    const p=new PNG({width:indices.length*64,height:64});
    indices.forEach((f,i)=>PNG.bitblt(frames[f],p,0,0,64,64,64*i,0));
    fs.writeFileSync(path.join(out,name+'.png'),PNG.sync.write(p));
    manifest.animations[name]={...animation};
  }
  // Alias dimensions must agree with the new sheets.
  for(const name of ['living_mandarin','living_bath'])
    manifest.animations[name].frames=manifest.animations.sit.frames;
  manifest.animations.living_butterfly.frames=manifest.animations.alert.frames;
  manifest.emotionEffects=true;
}
