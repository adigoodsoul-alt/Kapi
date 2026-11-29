// Small hand-placed pixel details on the approved body, not new identities.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';
const master=path.join(path.dirname(fileURLToPath(import.meta.url)),'../art-src/master-v2');
export const dailyDir=path.join(master,'daily');
function frame(name,i=0){
  const src=PNG.sync.read(fs.readFileSync(path.join(master,name+'.png')));
  const p=new PNG({width:64,height:64});
  PNG.bitblt(src,p,i*64,0,64,64,0,0);
  return p;
}
function clone(p){const o=new PNG({width:64,height:64});p.data.copy(o.data);return o;}
const colors={o:'29170d',s:'744021',f:'dc894f',h:'efa567',r:'e16b63',d:'4b2816',
  g:'477a49',l:'a2ba72',w:'fff4df'};
function stamp(p,x,y,rows){
  rows.forEach((row,j)=>[...row].forEach((v,i)=>{
    if(v==='.')return;
    if(!colors[v]||x+i<0||x+i>=64||y+j<0||y+j>=64)throw Error('invalid pixel');
    Buffer.from(colors[v]+'ff','hex').copy(p.data,((y+j)*64+x+i)*4);
  }));
  return p;
}
function shiftHead(p,dy){
  const o=clone(p);
  // Only alter the face above the shoulder; blend the head motion toward
  // the neck. Preserve the feet and the bottom half of the body.
  for(let x=28;x<64;x++){
    const shift=Math.round(dy*Math.min(1,(x-28)/8));
    for(let y=25;y<58;y++){
      const local=Math.round(shift*Math.min(1,(58-y)/7));
      const i=(y*64+x)*4,sy=y-local;
      p.data.copy(o.data,i,(sy*64+x)*4,(sy*64+x)*4+4);
    }
  }
  return o;
}
function mouth(p,open,x=46,y=47){
  return open===0?clone(p):stamp(clone(p),x,y,open===1?['.ooo.','..roo']:['.oooo.','ooddoo','odrroo','.oooo.']);
}
function melon(p,bite){
  // This small prop sits under the muzzle. Its extra two greens are
  // deliberately limited to the rind, not the character's palette.
  const rows=[
    ['....o.......','...oro......','..orrro.....','.orrorrro...','orrrrorrrro.','orrrrrrrrrro','.lllllllllo','..ggggggggo.','...ooooooo..'],
    ['...ooo......','..orrrroo...','.orrrrrrrro.','orrrrrrrrrro','.lllllllllo','..ggggggggo.','...ooooooo..'],
    ['....oooo....','...ollllo...','...oggggo...','....oooo....'],
  ][bite];
  stamp(p,44,64-rows.length,rows);
  return p;
}
function paw(p,up){
  if(!up)return clone(p);
  return stamp(clone(p),42,up===1?50:46,['..ooo.','.ofhfo','ofhhfo','ofhfo.','.ooo..']);
}
function playPose(p,n){
  // Bouncy invitation: lower the head while preserving actual ground
  // contact. This is an in-place game, not a second physics engine.
  const o=shiftHead(p,n);
  return n>1?stamp(o,36,57,['.ooo.','ofhfo','ofhfo','.ooo.']):o;
}
export const dailyAnimations={
  eat:{frames:8,fps:6,loop:true},
  daily_eat_small:{frames:8,fps:6,loop:true},
  daily_eat_last:{frames:8,fps:6,loop:true},
  groom:{frames:6,fps:5,loop:true},
  play:{frames:6,fps:7,loop:true},
  daily_yawn:{frames:6,fps:6,loop:false},
  daily_sniff:{frames:6,fps:7,loop:false},
  daily_satisfied:{frames:4,fps:4,loop:false},
  daily_wary:{frames:4,fps:5,loop:false},
  daily_delight:{frames:6,fps:5,loop:false},
};
export function writeLivingChew(destination){
  const idle=frame('canonical_idle'),lowered=shiftHead(idle,5);
  const poses=[idle,shiftHead(idle,2),mouth(lowered,1,46,51),
    mouth(lowered,2,46,51),mouth(shiftHead(idle,2),1,46,49),idle,mouth(idle,1),idle];
  const sheet=new PNG({width:64*poses.length,height:64});
  poses.forEach((p,i)=>PNG.bitblt(p,sheet,0,0,64,64,64*i,0));
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  fs.writeFileSync(destination,PNG.sync.write(sheet));
}
export function writeDailySheets(){
  const idle=frame('canonical_idle'),sit=frame('rest/sit');
  const lowered=shiftHead(idle,5),pleased=frame('affection',2);
  const chew=bite=>[idle,shiftHead(idle,2),mouth(lowered,1,46,51),
    mouth(lowered,2,46,51),mouth(shiftHead(idle,2),1,46,49),
    idle,mouth(idle,1),idle].map(p=>melon(clone(p),bite));
  const poses={
    eat:chew(0),
    daily_eat_small:chew(1),
    daily_eat_last:chew(2),
    groom:[sit,paw(sit,1),paw(sit,2),paw(shiftHead(sit,1),2),paw(sit,1),sit],
    play:[idle,playPose(idle,2),playPose(idle,3),frame('walk_motion',2),frame('walk_motion',4),idle],
    daily_yawn:[sit,mouth(sit,1,44,42),mouth(sit,2,44,42),mouth(shiftHead(sit,-1),2,44,41),mouth(sit,1,44,42),sit],
    daily_sniff:[idle,shiftHead(idle,1),shiftHead(idle,2),shiftHead(idle,1),shiftHead(idle,2),idle],
    daily_satisfied:[idle,frame('rest/rest_blink',1),shiftHead(idle,1),idle],
    daily_wary:[sit,frame('alert',1),frame('alert',2),sit],
    daily_delight:[sit,frame('affection',1),pleased,frame('affection',3),pleased,sit],
  };
  fs.mkdirSync(dailyDir,{recursive:true});
  for(const [name,frames] of Object.entries(poses)){
    const a=dailyAnimations[name];
    if(frames.length!==a.frames)throw Error(name);
    const sheet=new PNG({width:64*frames.length,height:64});
    frames.forEach((p,i)=>PNG.bitblt(p,sheet,0,0,64,64,i*64,0));
    fs.writeFileSync(path.join(dailyDir,name+'.png'),PNG.sync.write(sheet));
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv[2]==='--living'){
    writeLivingChew(path.join(master,'living','living_chew.png'));
    console.log('Living: 8 body-only chewing frames.');
  }else{
    writeDailySheets();
    console.log('Daily: 10 sheets, 62 frames.');
  }
}
