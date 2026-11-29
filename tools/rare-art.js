// Short, hand-placed pixel variations of the approved key poses.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
const master=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
export const rareDir=path.join(master,'rare');
function frame(name,i=0){
  const src=PNG.sync.read(fs.readFileSync(path.join(master,name+'.png')));
  const p=new PNG({width:64,height:64});
  PNG.bitblt(src,p,i*64,0,64,64,0,0);
  return p;
}
function clone(p){const o=new PNG({width:64,height:64});p.data.copy(o.data);return o;}
const palette={o:'29170d',d:'744021',f:'dc894f',h:'efa567',r:'e16b63',g:'477a49',l:'a2ba72',w:'fff4df'};
function stamp(p,x,y,rows){
  const o=clone(p);
  rows.forEach((row,j)=>[...row].forEach((v,i)=>{
    if(v!=='.')Buffer.from(palette[v]+'ff','hex').copy(o.data,((y+j)*64+x+i)*4);
  }));
  return o;
}
export const rareAnimations={
  rare_sneeze:{frames:7,fps:10,loop:false},
  rare_scratch:{frames:6,fps:5,loop:false},
  rare_hiccup:{frames:4,fps:5,loop:false},
  rare_dream:{frames:6,fps:4,loop:false},
  rare_mandarin:{frames:6,fps:2.5,loop:false},
};
export function writeRareSheets(){
  const idle=frame('canonical_idle'),sit=frame('rest/sit'),sleep=frame('rest/sleep');
  const sniff=frame('daily/daily_sniff',2),blink=frame('rest/rest_blink',1);
  const compressed=frame('motion/motion_crouch',1);
  const sneeze=stamp(compressed,48,48,['.oo.','orr.','.oo.']);
  const scratch=(y)=>stamp(sit,26,y,['..oo.','.ofho','ofhfo','.ooo.']);
  const dream=(y)=>stamp(sleep,32,y,['.ooo.','ofhfo','.ooo.']);
  const fruit=(x)=>stamp(sit,x,24,['...gg...','..olgo..','.ohhhho.','ohffffdo','ohffffdo','.oddddo.','..oooo..']);
  const poses={
    rare_sneeze:[idle,sniff,blink,sneeze,compressed,blink,idle],
    rare_scratch:[sit,scratch(54),scratch(51),scratch(54),scratch(51),sit],
    rare_hiccup:[idle,frame('rest/rest_breathe',1),compressed,idle],
    rare_dream:[sleep,dream(57),dream(55),dream(57),frame('rest/sleep',2),sleep],
    rare_mandarin:[fruit(36),fruit(35),fruit(36),fruit(37),fruit(36),fruit(36)],
  };
  fs.mkdirSync(rareDir,{recursive:true});
  for(const [name,frames] of Object.entries(poses)){
    const sheet=new PNG({width:64*frames.length,height:64});
    frames.forEach((p,i)=>PNG.bitblt(p,sheet,0,0,64,64,i*64,0));
    fs.writeFileSync(path.join(rareDir,name+'.png'),PNG.sync.write(sheet));
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  writeRareSheets();
  console.log('Rare: 5 sheets, 29 frames.');
}
