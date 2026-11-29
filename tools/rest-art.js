// Pixel-level rest cycle derived from the approved Master V2 key poses.
// All output is isolated from the default sprites and the approved pilot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const master = path.join(root, 'art-src', 'master-v2');
export const restDir = path.join(master, 'rest');
const palette = ['29170d', '4b2816', 'dc894f', 'e16b63'];
const pixel = (p, x, y) => (y * 64 + x) * 4;
function frame(name, i = 0) {
  const src = PNG.sync.read(fs.readFileSync(path.join(master, name + '.png')));
  const p = new PNG({ width: 64, height: 64 });
  PNG.bitblt(src, p, i * 64, 0, 64, 64, 0, 0);
  return p;
}
function clone(p) {
  const out = new PNG({width:64,height:64});
  p.data.copy(out.data);
  return out;
}
function paint(p, x, y, hex) {
  Buffer.from(hex + 'ff', 'hex').copy(p.data, pixel(p,x,y));
}
// One pixel of expansion over the back, gradually tapering toward the neck.
// The face and every foot remain unchanged, even in a padded 64x64 canvas.
function breathe(p, lift) {
  const out = clone(p);
  if (!lift) return out;
  for (let x = 10; x <= 32; x++) {
    let top = 0;
    while (top < 53 && !p.data[pixel(p,x,top)+3]) top++;
    const rise = Math.round(lift * Math.min(1, (x-9)/5, (33-x)/5));
    if (!rise || top >= 51) continue;
    for (let y = top-rise; y < 53; y++) {
      const sy = top + Math.floor((y-top+rise)*(53-top)/(53-top+rise));
      p.data.copy(out.data,pixel(out,x,y),pixel(p,x,sy),pixel(p,x,sy)+4);
    }
  }
  return out;
}
function blink(p) {
  const out = clone(p);
  for (let y=39;y<=43;y++) for(let x=38;x<=42;x++) {
    const i=pixel(out,x,y);
    if (out.data[i+3] && [palette[0],palette[1]].includes(out.data.subarray(i,i+3).toString('hex')))
      paint(out,x,y,palette[2]);
  }
  for(let x=38;x<=42;x++) paint(out,x,42,palette[0]);
  return out;
}
function ear(p) {
  const out=clone(p);
  // Fold the little rear ear one row down without shifting the head.
  for(let y=34;y<38;y++) for(let x=32;x<=36;x++) {
    const i=pixel(out,x,y);
    if(y===34) out.data.fill(0,i,i+4);
    else p.data.copy(out.data,i,pixel(p,x,y-1),pixel(p,x,y-1)+4);
  }
  return out;
}
function neutral(p, open=false) {
  const out=clone(p);
  for(let i=0;i<out.data.length;i+=4) {
    if(out.data.subarray(i,i+3).toString('hex')===palette[3]) {
      Buffer.from(palette[2],'hex').copy(out.data,i);
    }
  }
  if(open) {
    for(let y=35;y<=38;y++) for(let x=36;x<=42;x++) {
      const i=pixel(out,x,y);
      if(out.data[i+3] && [palette[0],palette[1]].includes(out.data.subarray(i,i+3).toString('hex')))
        paint(out,x,y,palette[2]);
    }
    for(let y=36;y<=38;y++) for(let x=38;x<=39;x++) paint(out,x,y,palette[0]);
  }
  return out;
}
export const restAnimations = {
  rest_breathe: {frames:6,fps:3,loop:true},
  rest_blink: {frames:4,fps:10,loop:false,next:'idle'},
  rest_ears: {frames:4,fps:8,loop:false,next:'idle'},
  sit: {frames:4,fps:3,loop:true},
  sleep: {frames:6,fps:3,loop:true},
  rest_sit_down: {frames:4,fps:8,loop:false,next:'sit'},
  rest_stand_up: {frames:4,fps:8,loop:false,next:'idle'},
  rest_lie_idle: {frames:4,fps:6,loop:false,next:'sleep'},
  rest_lie_sit: {frames:4,fps:6,loop:false,next:'sleep'},
  rest_wake: {frames:4,fps:8,loop:false},
};
export const restTransitions = {
  'idle:sit':'rest_sit_down',
  'sit:idle':'rest_stand_up',
  'idle:sleep':'rest_lie_idle',
  'sit:sleep':'rest_lie_sit',
  'sleep:wake':'rest_wake',
};

export function writeRestSheets() {
  const idle=frame('canonical_idle');
  const seated=neutral(frame('affection',2),true);
  const sleepy=frame('drowsy',3);
  const down=[idle,neutral(frame('affection',0)),neutral(frame('affection',1)),seated];
  const lay=[idle,frame('drowsy',1),frame('drowsy',2),sleepy];
  const poses={
    rest_breathe:[0,1,1,1,0,0].map(n=>breathe(idle,n)),
    rest_blink:[idle,blink(idle),blink(idle),idle],
    rest_ears:[idle,ear(idle),ear(idle),idle],
    sit:[0,1,1,0].map(n=>breathe(seated,n)),
    sleep:[0,1,1,1,0,0].map(n=>breathe(sleepy,n)),
    rest_sit_down:down,
    rest_stand_up:[...down].reverse(),
    rest_lie_idle:lay,
    rest_lie_sit:[seated,neutral(frame('affection',0)),lay[2],sleepy],
    rest_wake:[...lay].reverse(),
  };
  fs.mkdirSync(restDir,{recursive:true});
  for(const [name,frames] of Object.entries(poses)) {
    if(frames.length!==restAnimations[name].frames) throw Error(name+' frame count');
    const sheet=new PNG({width:64*frames.length,height:64});
    frames.forEach((f,i)=>PNG.bitblt(f,sheet,0,0,64,64,64*i,0));
    fs.writeFileSync(path.join(restDir,name+'.png'),PNG.sync.write(sheet));
  }
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  writeRestSheets();
  console.log('Rest pack: 10 sheets, 44 frames.');
}
