// Imported pixel data from the user-reviewed concept sheets. No procedural
// joints or deformation; the packed indices preserve the normalized artwork.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {brotliDecompressSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const master=path.join(root,'art-src','master-v2');
const spec=JSON.parse(fs.readFileSync(path.join(master,'master-spec.json'),'utf8'));
const palette=[Buffer.alloc(4),...spec.palette.map(v=>Buffer.from(v.slice(1)+'ff','hex'))];
const groups={walk_motion:4,run:4,climb:4,jump_source:4,land_source:4,wake_source:6,groom:6,eat_source:6,emotions:6};
const total=44;
export function readApprovedFrames(){
  const raw=brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(master,'approved-pixels.br64'),'utf8'),'base64'));
  if(raw.length!==total*44*48/2||
     createHash('sha256').update(raw).digest('hex')!=='a34cdeb1af488d3f23a8014b3585fb8c7e02c1abeb541257e51651e60f383e41')
    throw Error('approved pixel checksum mismatch');
  let k=0;
  const result={};
  for(const [name,n] of Object.entries(groups)){
    result[name]=Array.from({length:n},()=>{
      const p=new PNG({width:64,height:64});
      for(let y=20;y<64;y++)for(let x=8;x<56;x+=2){
        const b=raw[k++],i=(y*64+x)*4;
        if(!palette[b>>4]||!palette[b&15])throw Error('invalid palette index');
        palette[b>>4].copy(p.data,i);palette[b&15].copy(p.data,i+4);
      }
      return p;
    });
  }
  return result;
}

// Each pair is a source group + index. Unavailable art is deliberately
// left as a known fallback, rather than relabelling an unrelated pose.
const W=i=>['walk_motion',i],R=i=>['run',i],C=i=>['climb',i],
  J=i=>['jump_source',i],L=i=>['land_source',i],K=i=>['wake_source',i],
  E=i=>['eat_source',i],M=i=>['emotions',i];
const track=(poses,fps,loop=false,extra={})=>({poses,animation:{frames:poses.length,fps,loop,...extra}});
export const approvedTracks={
  walk_motion:track([W(0),W(1),W(2),W(3)],6,true,{stride:24}),
  walk:track([W(0),W(1),W(2),W(3)],6,true,{stride:24}),
  run:track([R(0),R(1),R(2),R(3)],10,true,{stride:52}),
  climb:track([C(0),C(1),C(2),C(3)],6,true,{stride:24}),
  jump:track([J(0),J(1),J(2),J(3)],10),
  motion_crouch:track([M(0),J(0),J(0)],15),
  motion_rise:track([J(1),J(2)],6),
  motion_apex:track([J(2)],8),
  motion_descent:track([J(2),J(3)],5),
  fall:track([J(3),L(0)],4),
  motion_land:track([L(0),L(1),L(2),M(0)],10),
  motion_land_heavy:track([L(0),L(1),L(1),L(2),M(0)],8),
  rest_wake:track([M(2),K(1),K(2),M(0)],8),
  wake_motion:track([M(2),K(1),K(2),M(0)],8),
  wake:track([M(2),K(1),K(2),M(0)],8),
  motion_stretch:track([M(0),K(3),K(4),K(3),K(5),M(0)],6),
  // Hold a consistent standing pose between the new transitions. A
  // breathing/blink/ear cycle in the new style is still an art task.
  rest_breathe:track([M(0)],3,true),
  rest_blink:track([M(0)],3,true),
  rest_ears:track([M(0)],3,true),
  sit:track([M(1)],3,true),
  sleep:track([M(2),K(0),M(2)],2,true),
  rest_sit_down:track([M(0),M(1)],6,false,{next:'sit'}),
  rest_stand_up:track([M(1),M(0)],6,false,{next:'idle'}),
  rest_lie_idle:track([M(0),J(0),M(2)],6,false,{next:'sleep'}),
  rest_lie_sit:track([M(1),J(0),M(2)],6,false,{next:'sleep'}),
  living_chew:track([E(0),E(1),E(2),E(3),E(4),E(5)],6,true),
  alert:track([M(0),M(4),M(0)],5),
  affection:track([M(1),M(5),M(5),M(1)],5,true),
  daily_delight:track([M(1),M(5),M(1)],5),
  daily_satisfied:track([E(3),E(4),E(5)],5),
  daily_sniff:track([E(0),E(1),E(0)],5),
  drowsy:track([M(0),J(0),M(2)],3),
};
// Groom source is archived in the payload but not substituted: the
// revised sheet shows licking, not a convincing paw-to-face wash.
export function applyApprovedArt(out,manifest){
  const source=readApprovedFrames();
  for(const [name,{poses,animation}] of Object.entries(approvedTracks)){
    const png=new PNG({width:64*poses.length,height:64});
    poses.forEach(([group,i],j)=>PNG.bitblt(source[group][i],png,0,0,64,64,j*64,0));
    fs.writeFileSync(path.join(out,name+'.png'),PNG.sync.write(png));
    manifest.animations[name]={...animation};
  }
  // These composite props reuse the actual body sheet. Frame counts must
  // follow it; otherwise a one-frame sit would be sliced into narrow strips.
  for(const name of ['living_mandarin','living_bath'])
    manifest.animations[name]={...manifest.animations[name],frames:manifest.animations.sit.frames};
  manifest.animations.living_butterfly={...manifest.animations.living_butterfly,frames:manifest.animations.alert.frames};
  return manifest;
}
