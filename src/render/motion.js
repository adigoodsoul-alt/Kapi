// Presentation only: neither the gait nor the air pose influences physics.
export function motionHint(pet, set) {
  const has = name => !!set?.animations?.[name];
  if (pet.state === 'jump') {
    const name = pet.mode === 'ground' ? (pet.airborne ? 'motion_descent' : 'motion_crouch')
      : pet.vy < -100 ? 'motion_rise' : pet.vy > 100 ? 'motion_descent' : 'motion_apex';
    return has(name) ? name : null;
  }
  if (pet.state === 'land') {
    const name = pet.lastFall > 350 ? 'motion_land_heavy' : 'motion_land';
    return has(name) ? name : null;
  }
  // The roll is a visual one-shot in the already existing playFinish
  // phase. It must not be used on narrow shelves, in the air or in quiet.
  if(has('play_roll')&&pet.state==='play'&&pet.mode==='ground'&&
      pet.intentPhase==='playFinish'&&!pet.ctx?.quiet&&pet.support?.kind==='floor'&&
      Math.min(pet.x-pet.support.x1,pet.support.x2-pet.x)>=pet.body.w/2)
    return 'play_roll';
  // A brief awake rest is optional presentation of an existing idle
  // action. Never compete with a hand, expression, quiet or physics.
  if(set?.visualFinal1&&has('rest_relax')&&pet.state==='idle'&&pet.mode==='ground'&&
      pet.script?.name==='idle'&&!pet.asleep&&!pet.dailyCue&&!pet.rare?.cue&&!pet.micro?.cue&&
      pet.stateTime>=2&&pet.stateTime<6.5&&!pet.ctx?.quiet&&!pet.ctx?.hovered&&
      !pet.ctx?.gentleHand&&!pet.ctx?.pointerDown&&!pet.ctx?.grab&&pet.support?.kind==='floor'&&
      Math.min(pet.x-pet.support.x1,pet.support.x2-pet.x)>=pet.body.w/2)
    return 'rest_relax';
  return null;
}

// Do not override a physical/semantic cue; called only as its fallback.
export function moodHint(pet,set){
  if(pet.mode!=='ground'||pet.state!=='idle'||pet.asleep||pet.stateTime<1||
      pet.dailyCue||pet.rare?.cue)return null;
  const mood=pet.brain?.mood;
  const name=mood==='cheerful'?'mood_cheerful':mood==='cautious'?'mood_cautious':null;
  return name&&set?.animations?.[name]?name:null;
}
// Sample each fixed simulation step, not each render frame. Moving shelves
// carry the pet but should not advance a gait. Count the commanded movement
// relative to the shelf's origin. Ignore discontinuities and state changes.
export class MotionClock {
  constructor(){this.last=null;this.distance=0;}
  reset(){this.last=null;this.distance=0;}
  sample(pet){
    const current={
      serial:pet.stateSerial,state:pet.state,mode:pet.mode,
      x:pet.x,y:pet.y,src:pet.support?.src,
      ox:pet.support?.ox??0,facing:pet.facing,
    };
    const last=this.last;
    this.last=current;
    if(!last||last.serial!==current.serial||last.mode!==current.mode||last.src!==current.src||last.facing!==current.facing){
      this.distance=0;
      return;
    }
    let d=0;
    if(current.mode==='ground'&&['walk','run'].includes(current.state)&&last.facing===current.facing){
      d=Math.abs(current.x-last.x-(current.ox-last.ox));
    }else if(current.mode==='climb'&&current.state==='climb'){
      d=Math.abs(current.y-last.y);
    }
    // At 60 Hz no intentional gait crosses 16 screen pixels in a step.
    if(Number.isFinite(d)&&d<=16)this.distance+=d;
  }
}
