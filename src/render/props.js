// Small independent pixel-art layers. Coordinates are relative to the
// feet anchor, in sprite pixels. Props never participate in hit testing.
const colors={o:'#29170d',d:'#744021',f:'#dc894f',h:'#efa567',r:'#e16b63',
  g:'#477a49',l:'#a2ba72',w:'#fff4df',b:'#547f99',a:'#8bc5c8',t:'#9a6745',
  y:'#ffd45b',p:'#c9b0e8',s:'#ef8585',v:'#c9c4b8'};
const melon=[
  ['....o.......','...oro......','..orrro.....','.orrorrro...','orrrrorrrro.','orrrrrrrrrro','.lllllllllo','..ggggggggo.','...ooooooo..'],
  ['...ooo......','..orrrroo...','.orrrrrrrro.','orrrrrrrrrro','.lllllllllo','..ggggggggo.','...ooooooo..'],
  ['....oooo....','...ollllo...','...oggggo...','....oooo....'],
];
const mandarin=['...gg...','..olgo..','.ohhhho.','ohffffdo','ohffffdo','.oddddo.','..oooo..'];
const butterfly=[
  ['rr...rr','rhr.rhr','.rrdrr.','..odo..','..o.o..'],
  ['.r...r.','.hr.rh.','..rdr..','..odo..','..o.o..'],
];
const tub=Array.from({length:14},(_,y)=>{
  const inset=y===0||y===13?4:y===1||y>=11?3:y>=8?2:1;
  return Array.from({length:50},(_,x)=>{
    if(x<inset||x>=50-inset)return '.';
    if(x===inset||x===49-inset||y===0||y===3||y===13)return 'o';
    if(y<3)return (x+y)%11===0?'w':'a';
    if(y===5||y===10)return 'd';
    return x%7===0?'d':y===4?'h':'t';
  }).join('');
});
// Four phases of small ripples at the waterline. The tub's outline and
// wooden front remain fixed, and the water cannot change the body hitbox.
const ripples=Array.from({length:4},(_,phase)=>tub.map((row,y)=>{
  if(y!==1&&y!==2)return row;
  return [...row].map((c,x)=>c==='a'||c==='w'?((x+phase*2+y*3)%11<3?'w':'a'):c).join('');
}));
export function livingHint(pet,hint,bank){
  const watching=bank.set?.visualFinal2&&hint==='alert'&&pet.mode==='ground'&&pet.state==='idle'&&
    pet.encounters?.object&&['spotButterfly','watchButterfly'].includes(pet.intentPhase);
  const living=pet.state==='eat'?'living_chew':
    watching?'living_butterfly':
    {rare_mandarin:'living_mandarin',rare_butterfly:'living_butterfly',rare_bath:'living_bath'}[hint];
  return living&&bank.image(bank.set?.animations?.[living])?living:hint;
}
export function encounterProp(pet,quiet=false){
  if(quiet||pet.mode!=='ground')return null;
  const o=pet.encounters?.object;
  if(o){
    const age=Math.max(0,pet.time-o.started),f=Math.floor(age*8)%2;
    const worldX=Math.round(o.x+12*Math.sin(age*2)),worldY=Math.round(o.y-75+8*Math.sin(age*3));
    return {rows:butterfly[f],worldX,worldY,key:'worldfly:'+worldX+':'+worldY+':'+f};
  }
  return null;
}
export function propHint(pet,view,quiet=false,box=null,final2=false){
  if(quiet||pet.mode!=='ground')return null;
  const name=view.anim?.name;
  if(name==='living_chew'&&pet.state==='eat'){
    const stage=pet.dailyCue==='mealLast'?2:pet.dailyCue==='mealSmall'?1:0;
    const x=Number.isFinite(box?.muzzleX)?Math.round(box.muzzleX-view.anim.frameW/2-5):12;
    return {rows:melon[stage],x,y:-melon[stage].length,key:'melon:'+stage+':'+x};
  }
  const active=pet.rare?.active;
  if(!active)return null;
  const age=Math.max(0,pet.time-active.started);
  if(name==='living_mandarin'&&active.name==='mandarin'){
    const wobble=Math.round(Math.sin(age*3));
    const x=box?.head?Math.round(box.head.x-view.anim.frameW/2-mandarin[0].length/2)+wobble:4+wobble;
    const y=box?.head?box.head.y-view.anim.frameH-mandarin.length+1:-38;
    return {rows:mandarin,x,y,key:'orange:'+x+':'+y};
  }
  if(name==='living_butterfly'&&active.name==='butterfly'){
    // Keep an independently moving butterfly outside the muzzle, not
    // directly over the eyes when the pet raises its head.
    const x=final2&&box?.muzzleX!==undefined?
      Math.max(23,Math.round(box.muzzleX-view.anim.frameW/2+6))+Math.round(3*Math.sin(age*2)):
      26+Math.round(7*Math.sin(age*2));
    const y=final2&&box?.head?box.head.y-view.anim.frameH-8+Math.round(3*Math.sin(age*3)):
      -36+Math.round(5*Math.sin(age*3));
    const f=Math.floor(age*8)%2;
    return {rows:butterfly[f],x,y,key:'fly:'+x+':'+y+':'+f};
  }
  if(name==='living_bath'&&active.name==='bath'){
    const phase=Math.floor(age*4)%4;
    return {rows:final2?ripples[phase]:tub,x:-25,y:-14,key:final2?'bath:'+phase:'bath'};
  }
  return null;
}
export function previewProp(view,time,box=null,final2=false,final4=false){
  const original=view.anim?.name;
  const name=final4?({eat:'living_chew',daily_eat_small:'living_chew',daily_eat_last:'living_chew',
    rare_mandarin:'living_mandarin'}[original]??original):original;
  const rare={living_mandarin:'mandarin',living_bath:'bath',living_butterfly:'butterfly'}[name];
  if(!rare&&name!=='living_chew')return null;
  const age=time%6;
  return propHint({mode:'ground',state:'eat',time:age,
    dailyCue:final4&&original==='daily_eat_last'?'mealLast':final4&&original==='daily_eat_small'?'mealSmall':
      age>=4?'mealLast':age>=2?'mealSmall':null,
    rare:{active:rare?{name:rare,started:0}:null}},name!==original?
      {...view,anim:{...view.anim,name}}:view,false,box,final2);
}
export function drawProp(ctx,prop,sx,sy,facing,scale,origin={x:0,y:0}){
  if(!prop)return null;
  const w=Math.max(...prop.rows.map(r=>r.length));
  const fixed=Number.isFinite(prop.worldX)&&Number.isFinite(prop.worldY);
  if(fixed)facing=1;
  const x=fixed?Math.round(prop.worldX-origin.x-w*scale/2):sx+(facing<0?-prop.x-w:prop.x)*scale;
  const y=fixed?Math.round(prop.worldY-origin.y):sy+prop.y*scale;
  for(let j=0;j<prop.rows.length;j++)for(let i=0;i<prop.rows[j].length;i++){
    const c=colors[prop.rows[j][i]];
    if(!c)continue;
    ctx.fillStyle=c;
    ctx.fillRect(x+(facing<0&&!prop.upright?w-1-i:i)*scale,y+j*scale,scale,scale);
  }
  return {x,y,w:w*scale,h:prop.rows.length*scale};
}
