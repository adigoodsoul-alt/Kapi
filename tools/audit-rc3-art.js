// Read-only acceptance audit of the actual packaged RC3 artwork.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {measureFrame,previewGeometry} from '../src/render/frame-geometry.js';
import {drawProp,previewProp} from '../src/render/props.js';
import {previewEmotions} from '../src/render/emotions.js';

export function auditArtwork(dir){
  const set=loadSprites(dir,STATES),problems=[],sheets=new Map();
  for(const a of Object.values(set.animations))if(a.file){
    if(sheets.has(a.file)){
      if(sheets.get(a.file).length!==a.frames)problems.push('inconsistent alias '+a.name);
      continue;
    }
    const sheet=PNG.sync.read(fs.readFileSync(path.join(dir,a.file)));
    if(a.frameW!==64||a.frameH!==64)problems.push('noncanonical canvas '+a.file);
    const frames=[];
    for(let i=0;i<a.frames;i++){
      const p=new PNG({width:a.frameW,height:a.frameH});
      PNG.bitblt(sheet,p,i*a.frameW,0,a.frameW,a.frameH,0,0);
      const box=measureFrame(p.data,p.width,p.height,true);
      let area=0,partial=0,edge=0;
      for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++){
        const alpha=p.data[(y*p.width+x)*4+3];
        if(alpha>0&&alpha<255)partial++;
        if(alpha>=16){area++;if(x===0||x===p.width-1||y===0)edge++;}
      }
      if(!area||partial||edge)problems.push(a.file+':'+i+' area='+area+' partial='+partial+' edge='+edge);
      frames.push({box,area,hash:createHash('sha256').update(p.data).digest('hex')});
    }
    sheets.set(a.file,frames);
  }
  const cliffs=[];
  for(const [file,frames] of sheets)for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i];
    const height=Math.abs(a.box.h-b.box.h),ratio=Math.max(a.area,b.area)/Math.max(1,Math.min(a.area,b.area));
    if(height>=8||ratio>=1.35)cliffs.push({file,from:i-1,to:i,height,areaRatio:+ratio.toFixed(2)});
  }
  const clipping=new Set();
  let samples=0;
  for(const a of Object.values(set.animations))if(a.file){
    const geom=previewGeometry(a,set.scale);
    for(const [frame,{box}] of sheets.get(a.file).entries()){
      const view={anim:a,frame};
      // Sweep every animation's independent accessory/effect clocks.
      for(let step=0;step<60;step++){
        const age=step/10;
        const prop=previewProp(view,age,box,true,true);
        const effects=previewEmotions(view,box,age,true,true);
        for(const facing of [-1,1]){
          samples++;
          for(const layer of [prop,...effects]){
            if(!layer)continue;
            const ctx={fillRect(x,y,w,h){
              if(x<0||y<0||x+w>geom.width||y+h>geom.height)clipping.add(a.name+':'+layer.key.split(':')[0]);
            }};
            drawProp(ctx,layer,geom.width/2,geom.baseY,facing,geom.scale);
          }
        }
      }
    }
  }
  const transitionEnds=[];
  for(const [key,name] of Object.entries(set.transitions??{})){
    const a=set.animations[name],target=set.animations[key.split(':')[1]];
    const targetName=target?.variants?.[0]?.name??target?.name;
    const b=set.animations[targetName];
    // wake has no next; it is a separate one-shot pose.
    if(a?.next&&b?.file)transitionEnds.push({transition:key,track:name,
      equal:sheets.get(a.file).at(-1).hash===sheets.get(b.file)[0].hash});
  }
  return {animations:Object.keys(set.animations).length,sheets:sheets.size,
    frames:[...sheets.values()].reduce((n,f)=>n+f.length,0),
    previewSamples:samples,manifestProblems:set.problems,problems,
    clipping:[...clipping].sort(),transitionEnds,cliffs};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=path.resolve('dist/Kapi-2.0.0-rc.3-win-x64');
  const result=auditArtwork(path.join(root,'resources','app','sprites'));
  fs.writeFileSync(path.resolve('dist/rc3-art-audit.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
  if(result.manifestProblems.length||result.problems.length||result.clipping.length||
      result.transitionEnds.some(t=>!t.equal))process.exitCode=1;
}
