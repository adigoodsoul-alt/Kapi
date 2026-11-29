// Close the remaining legacy fallbacks without changing physical dimensions.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {mirrorPose} from './final3-art.js';
import {matchFur} from './final1-art.js';
import {readSheet,scalePose} from './polish-art.js';
const dir=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
const palette=[Buffer.alloc(4),...JSON.parse(fs.readFileSync(path.join(dir,'master-spec.json'),'utf8')).palette.map(c=>Buffer.from(c.slice(1)+'ff','hex'))];
export function readStandingTurn(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(dir,'final4-turn-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==6*2048||createHash('sha256').update(raw).digest('hex')!=='3682668f4c0368fab3368cb69f4025177a5b57caab17a134d9cfd88f3919d133')
    throw Error('standing turn checksum mismatch');
  return Array.from({length:6},(_,i)=>{
    const p=new PNG({width:64,height:64});
    for(let j=0;j<2048;j++){
      const b=raw[i*2048+j];palette[b>>4].copy(p.data,j*8);palette[b&15].copy(p.data,j*8+4);
    }
    return p;
  });
}
export const modernFallbacks={
  idle_calm:'rest_breathe',idle_blink:'rest_blink',idle_settle:'rest_breathe',idle_zen:'rest_breathe',
  land_soft:'motion_land',land_splat:'motion_land_heavy',
  eat:'living_chew',daily_eat_small:'living_chew',daily_eat_last:'living_chew',
  rare_mandarin:'living_mandarin'
};
export function applyFinal4Art(out,manifest){
  const idle=readSheet(out,'rest_breathe',manifest)[0],raw=readStandingTurn();
  const frames=[idle,...raw.slice(1,5).map(p=>matchFur(scalePose(p,.88))),mirrorPose(idle)];
  const sheet=new PNG({width:64*frames.length,height:64});
  frames.forEach((f,i)=>PNG.bitblt(f,sheet,0,0,64,64,64*i,0));
  fs.writeFileSync(path.join(out,'turn_stand.png'),PNG.sync.write(sheet));
  manifest.animations.turn_stand={frames:6,fps:12,loop:false};
  // Keep the public names and old fallback durations. Point them to the
  // modern sheets with exactly the same frame counts as their targets.
  const retired=[];
  for(const [name,target] of Object.entries(modernFallbacks)){
    const a=manifest.animations[name],b=manifest.animations[target];
    retired.push(a.file??name+'.png');
    const seconds=a.frames/(a.fps??manifest.defaults?.fps??10);
    manifest.animations[name]={file:b.file??target+'.png',frames:b.frames,fps:b.frames/seconds,
      loop:a.loop??manifest.defaults?.loop??true,...(a.next?{next:a.next}:{})};
  }
  const used=new Set(Object.entries(manifest.animations).filter(([,a])=>!a.variants).map(([n,a])=>a.file??n+'.png'));
  for(const file of retired)if(!used.has(file))fs.rmSync(path.join(out,file),{force:true});
  manifest.visualFinal4=true;
}
