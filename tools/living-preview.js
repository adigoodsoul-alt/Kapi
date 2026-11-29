// Render the actual independent prop layer into a contact sheet. The
// preview uses the same drawProp as the desktop and needs no live GUI.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
import {drawProp,previewProp} from '../src/render/props.js';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const master=path.join(root,'art-src','master-v2');
const sheet=new PNG({width:768,height:400});
const bg=Buffer.from('2d323bff','hex');
for(let i=0;i<sheet.data.length;i+=4)bg.copy(sheet.data,i);
const ctx={
  fillStyle:'#000000',
  fillRect(x,y,w,h){
    const color=Buffer.from(this.fillStyle.slice(1)+'ff','hex');
    for(let py=y;py<y+h;py++)for(let px=x;px<x+w;px++)
      if(px>=0&&py>=0&&px<sheet.width&&py<sheet.height)
        color.copy(sheet.data,(py*sheet.width+px)*4);
  },
};
const entries=[
  ['living_chew','living/living_chew',2,.5],
  ['living_chew','living/living_chew',2,2.5],
  ['living_chew','living/living_chew',2,4.5],
  ['living_mandarin','rest/sit',0,.3],
  ['living_butterfly','alert',2,.6],
  ['living_bath','rest/sit',0,.5],
];
for(const [i,[name,file,frame,time]] of entries.entries()){
  const png=PNG.sync.read(fs.readFileSync(path.join(master,file+'.png')));
  const x=128+i%3*256,y=188+Math.floor(i/3)*200,scale=3;
  for(let py=0;py<64;py++)for(let px=0;px<64;px++){
    const offset=(py*png.width+frame*64+px)*4;
    if(!png.data[offset+3])continue;
    ctx.fillStyle='#'+png.data.subarray(offset,offset+3).toString('hex');
    ctx.fillRect(x+(px-32)*scale,y+(py-64)*scale,scale,scale);
  }
  drawProp(ctx,previewProp({anim:{name}},time),x,y,1,scale);
}
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
fs.writeFileSync(path.join(root,'dist','master-living-sheet.png'),PNG.sync.write(sheet));
