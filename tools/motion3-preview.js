// Integer-scale contact sheets, using only the project's existing PNG codec.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
import {motion3Animations,motion3Dir} from './motion3-art.js';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const master=path.join(root,'art-src/master-v2');
const dist=path.join(root,'dist');
const font={
  a:'010/101/111/101/101',b:'110/101/110/101/110',c:'011/100/100/100/011',
  d:'110/101/101/101/110',e:'111/100/110/100/111',f:'111/100/110/100/100',
  g:'011/100/101/101/011',h:'101/101/111/101/101',i:'111/010/010/010/111',
  j:'001/001/001/101/010',k:'101/101/110/101/101',l:'100/100/100/100/111',
  m:'101/111/111/101/101',n:'101/111/111/111/101',o:'010/101/101/101/010',
  p:'110/101/110/100/100',q:'010/101/101/111/011',r:'110/101/110/101/101',
  s:'011/100/010/001/110',t:'111/010/010/010/010',u:'101/101/101/101/111',
  v:'101/101/101/101/010',w:'101/101/111/111/101',x:'101/101/010/101/101',
  y:'101/101/010/010/010',z:'111/001/010/100/111',
  '2':'110/001/010/100/111','3':'110/001/010/001/110',
  '_':'000/000/000/000/111',' ':'000/000/000/000/000',
};
const bg=Buffer.from('2d323bff','hex'),fg=Buffer.from('eee8dbff','hex');
function canvas(w,h){
  const p=new PNG({width:w,height:h});
  for(let i=0;i<p.data.length;i+=4)bg.copy(p.data,i);
  return p;
}
function pixel(p,x,y,color){
  if(x>=0&&x<p.width&&y>=0&&y<p.height)color.copy(p.data,(y*p.width+x)*4);
}
function label(p,word,x,y){
  for(const [i,ch] of [...word.toLowerCase()].entries()){
    const glyph=font[ch]??font[' '];
    glyph.split('/').forEach((row,j)=>[...row].forEach((v,k)=>{
      if(v==='1')for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++)
        pixel(p,x+i*8+k*2+dx,y+j*2+dy,fg);
    }));
  }
}
function draw(p,file,x,y,sample=false){
  const png=PNG.sync.read(fs.readFileSync(file)),n=png.width/64;
  const frames=sample&&n>=4?[0,Math.floor(n/3),Math.floor(2*n/3),n-1]:Array.from({length:n},(_,i)=>i);
  frames.forEach((f,j)=>{
    for(let sy=0;sy<64;sy++)for(let sx=0;sx<64;sx++){
      const offset=(sy*png.width+f*64+sx)*4;
      if(!png.data[offset+3])continue;
      const color=png.data.subarray(offset,offset+4);
      for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++)
        pixel(p,x+j*136+sx*2+dx,y+sy*2+dy,color);
    }
  });
}
fs.mkdirSync(dist,{recursive:true});
const names=Object.keys(motion3Animations).sort();
const sheet=canvas(1010,names.length*140+24);
label(sheet,'motion 3',8,8);
names.forEach((name,i)=>{
  label(sheet,name,8,28+i*140);
  draw(sheet,path.join(motion3Dir,name+'.png'),178,24+i*140);
});
fs.writeFileSync(path.join(dist,'master-motion3-sheet.png'),PNG.sync.write(sheet));
const selected=['walk_motion','run','motion_rise','motion_apex','motion_descent','climb','fall','dragged','motion_stretch','rest_wake'];
const compare=canvas(1280,selected.length*140+24);
label(compare,'motion 2',178,8);label(compare,'motion 3',730,8);
selected.forEach((name,i)=>{
  const old=name==='walk_motion'?'walk_motion.png':name==='rest_wake'?'rest/rest_wake.png':'motion/'+name+'.png';
  label(compare,name,8,28+i*140);
  draw(compare,path.join(master,old),178,24+i*140,true);
  draw(compare,path.join(motion3Dir,name+'.png'),730,24+i*140,true);
});
fs.writeFileSync(path.join(dist,'master-motion3-compare.png'),PNG.sync.write(compare));
console.log('Motion 3 contact sheets generated.');
