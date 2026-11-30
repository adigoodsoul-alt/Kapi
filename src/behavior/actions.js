// What the pet can decide to do. Each action is a row in the table: when it
// is possible (`can`), how much she wants it right now (`score`), how long to
// wait before repeating it (`cooldown`), and a script (`run`, a generator
// that advances one simulation step per `yield`).
//
// Interrupt scripts (fall, dragged, scared, poked, night sleep) are started
// by the pet directly, bypassing the scoring.

import { planClimbRoute } from '../world/navigation.js';

export const SPEED = { walk: 70, run: 290, climb: 110 };

// A hop with nothing to land on: 0.55 s in the air, about 100 px up.
const HOP_TIME = 0.55;
const HOP_VY = -715;

// --- script building blocks -------------------------------------------------

// Stay in a state for a while, glancing around or at the cursor.
export function* hold(pet, state, secs, { look = true, faceCursor = false } = {}) {
  pet.setState(state);
  for (let t = 0; t < secs; t += pet.dt) {
    if (look) pet.attend(faceCursor);
    yield;
  }
}

// Semantic cue lasts exactly as long as its action; a physical interruption
// clears it in Pet.start/endScript even when the generator is abandoned.
export function* cueHold(pet, cue, state, secs, options) {
  pet.dailyCue = cue;
  yield* hold(pet, state, secs, options);
  pet.dailyCue = null;
}

// One step of walking along the current shelf. Returns true on arrival.
export function stepToward(pet, tx, gait, drop = false) {
  const s = pet.support;
  const target = drop ? tx : Math.min(Math.max(tx, s.x1), s.x2);
  const d = target - pet.x;
  if (Math.abs(d) < 1) return true;
  pet.facing = d > 0 ? 1 : -1;
  pet.setState(gait);
  pet.x += Math.sign(d) * Math.min(Math.abs(d), SPEED[gait] * pet.speedMul * pet.dt);
  return false;
}

// Walk to x on the current shelf. With `drop` she walks off its end and falls.
export function* walkTo(pet, tx, gait = 'walk', { drop = false } = {}) {
  while (pet.mode === 'ground') {
    if (stepToward(pet, tx, gait, drop)) return true;
    yield;
  }
  return false;
}

// Walk under the target shelf, climb straight up, step onto it.
export function* climb(pet, target) {
  if (!(yield* walkTo(pet, target.climbX))) return false;
  const live = pet.ctx.world.findSupport(target.shelf.src, pet.x, 2);
  if (!live || pet.y - live.y < 1 || pet.y - live.y > 750) return false;
  pet.mode = 'climb';
  pet.setState('climb');
  for (let t = 0; t < 12; t += pet.dt) {
    const s = pet.ctx.world.findSupport(target.shelf.src, pet.x, 4);
    if (!s) { pet.startFalling(); return false; }
    pet.y -= SPEED.climb * pet.speedMul * pet.dt;
    if (pet.y <= s.y) {
      // The search tolerates a few pixels of contact error, but a landed
      // pet must actually be on the current (possibly moved) shelf.
      pet.x = Math.min(Math.max(pet.x, s.x1), s.x2);
      pet.y = s.y;
      pet.standOn(s);
      return true;
    }
    yield;
  }
  pet.startFalling();
  return false;
}

export function* climbExpedition(pet, goal) {
  const started = pet.time;
  for (let leg = 0; leg < 3 && pet.time - started < 45; leg++) {
    if (pet.mode !== 'ground' || pet.needs.energy < 0.25 || pet.brain.stress > 0.6 || pet.ctx.quiet) return false;
    const route = planClimbRoute(pet.ctx.world, pet.support, pet.x, new Set([goal]), { maxLegs: 3 - leg });
    if (!route?.length) return false;
    pet.intentPhase = 'routeClimb';
    if (!(yield* climb(pet, route[0]))) return false;
    if (pet.support.src === goal) return true;
    pet.intentPhase = 'routeSurvey';
    yield* hold(pet, 'idle', pet.rng.range(0.5, 1.2));
  }
  return false;
}

// Leave the ground with a given velocity and ride the arc out. `airborne`
// tells the interrupt layer this flight is on purpose, so it is not taken
// over as a fall.
export function* leap(pet, vx, vy) {
  pet.airborne = true;
  pet.startFalling(vx, vy);
  pet.setState('jump');
  while (pet.mode === 'air') yield;
  pet.airborne = false;
  yield* hold(pet, 'land', pet.oneShot.land, { look: false });
}

// Crouch, then jump onto another shelf.
export function* jumpTo(pet, target) {
  pet.facing = target.x >= pet.x ? 1 : -1;
  const v = pet.launchFor(target);
  if (!v) return false;
  yield* hold(pet, 'jump', 0.2, { look: false });
  if (pet.mode !== 'ground') return false;
  yield* leap(pet, v.vx, v.vy);
  return true;
}

// Get in the way of whatever is being typed: climb onto the line of text and
// amble along it after the caret. When Windows gives no caret (Chromium and
// friends draw their own), she settles for the window being typed in and
// hangs around under it.
export function* pester(pet) {
  const line = pet.ctx.world.shelves.find(s => s.kind === 'caret');
  if (line && pet.support && pet.support.kind !== 'caret') {
    const hop = pet.jumpTargets().find(t => t.shelf.kind === 'caret');
    const up = hop ? null : pet.climbOptions().find(t => t.shelf.kind === 'caret');
    if (hop) { if (!(yield* jumpTo(pet, hop))) return; }
    else if (up) { if (!(yield* climb(pet, up))) return; }
  }
  for (let t = 0, gone = 0; t < 24 && gone < 3; t += pet.dt) {
    if (pet.mode !== 'ground') return;
    const spot = pet.ctx.idleSec < 10 ? pet.ctx.typing : null;
    gone = spot ? 0 : gone + pet.dt;
    const x = !spot ? null : spot.kind === 'caret' ? spot.x : spot.area.x + spot.area.w / 2;
    if (x === null || Math.abs(x - pet.x) < 45) {
      pet.setState('idle');
      if (x !== null) pet.facing = Math.sign(x - pet.x) || pet.facing;
    } else {
      // Reaching the edge of a short shelf is still an arrival, even when
      // the caret is beyond it. Do not keep walking in place.
      if (stepToward(pet, x - Math.sign(x - pet.x) * 30, 'walk')) {
        pet.setState('idle');
        pet.facing = Math.sign(x - pet.x) || pet.facing;
      }
    }
    yield;
  }
}

function* sitWatching(pet, secs) {
  pet.setState(pet.rng.chance(0.5) ? 'sit' : 'idle');
  let away = 0;
  for (let t = 0; t < secs && away < 2; t += pet.dt) {
    const c = pet.ctx.cursor;
    away = c && c.dist < 900 ? 0 : away + pet.dt;
    pet.attend(true);
    yield;
  }
}

export function* nap(pet, secs, { untilUserBack = false, alreadyAsleep = false } = {}) {
  if (!alreadyAsleep) {
    const duration = pet.rng.range(1.5, 3);
    if (pet.needs.energy < 0.4) {
      yield* cueHold(pet, 'yawn', 'sit', 1, {look:false});
      yield* hold(pet, 'sit', duration - 1);
    } else yield* hold(pet, 'sit', duration);
  }
  for (;;) {
  const sleepStarted = pet.time;
  pet.asleep = true;
  pet.setState('sleep');
  for (let t = 0; ; t += pet.dt) {
    if (untilUserBack ? !pet.ctx.night || (t > 5 && pet.ctx.idleSec < 3) : t >= secs) break;
    if (t >= 20 && pet.brain.hunger >= 0.78) break;
    if (!untilUserBack && t > 20 && pet.needs.energy >= 1 && (!pet.ctx.night||pet.ctx.idleSec<600)) break;
    yield;
  }
  const slept = pet.time - sleepStarted;
  const dawn = untilUserBack && !pet.ctx.night && slept >= 20;
  pet.asleep = false;
  pet.wokeAt = pet.time;
  yield* hold(pet, 'wake', pet.oneShot.wake, { look: false });
  yield* hold(pet, 'groom', pet.rng.range(2.5, 4), { look: false });
  if (slept >= 20 && pet.needs.energy > 0.35 && pet.brain.stress < 0.4)
    yield* cueHold(pet, 'stretch', 'idle', 1, {look:false});
  if (dawn) {
    yield* morningRitual(pet);
    break;
  }
  if (!untilUserBack || pet.brain.hunger < 0.78) break;
  pet.intentPhase = 'nightSnack';
  yield* meal(pet,'nightSnack');
  if (!pet.ctx.night || pet.ctx.idleSec <= 600 || pet.brain.hunger >= 0.25) break;
  pet.intentPhase = 'nightSettle';
  yield* hold(pet, 'sit', 2, {look:false});
  if (!pet.ctx.night || pet.ctx.idleSec <= 600) break;
  }
}

// A bounded morning sequence, using existing learned activity preferences.
// No new persistent fields or independent source of random decisions.
export function* morningRitual(p) {
  const src = p.support?.src;
  const valid = () => p.mode === 'ground' && p.support?.src === src &&
    !p.ctx.night && !p.ctx.quiet && p.brain.stress < 0.4;
  if (!valid()) return;
  if (p.brain.hunger >= 0.35) {
    yield* meal(p, 'morningMeal');
  }
  if (!valid() || p.needs.energy < 0.45 || p.brain.hunger >= 0.7) return;
  p.intentPhase = 'morningSurvey';
  yield* hold(p, 'idle', 2, {look:false});
  if (!valid() || p.needs.energy < 0.45 || p.brain.hunger >= 0.7) return;
  const candidates = [
    {name:'wander', score:0.16 + 0.15*p.persona.curiosity, allowed:width(p.support)>260},
    {name:'play', score:0.10 + 0.18*p.persona.playfulness, allowed:p.needs.energy>0.6 && p.brain.stress<0.25},
    {name:'groom', score:0.10 + 0.18*p.persona.laziness, allowed:true},
  ].filter(a=>a.allowed).map(a=>({...a,score:a.score+p.habits.bias(a.name)}));
  candidates.sort((a,b)=>b.score-a.score);
  const choice=candidates[0].name;
  if(choice==='wander'){
    p.intentPhase='morningWalk';
    const target=p.x+(p.support.x2-p.x>p.x-p.support.x1?1:-1)*120;
    for(let t=0;t<5;t+=p.dt){
      if(!valid())return;
      if(stepToward(p,target,'walk'))break;
      yield;
    }
  } else {
    p.intentPhase=choice==='play'?'morningPlay':'morningGroom';
    p.setState(choice==='play'?'play':'groom');
    for(let t=0;t<3;t+=p.dt){if(!valid())return;yield;}
  }
}

// --- interrupts ---------------------------------------------------------------

export function* fall(pet) {
  pet.setState('fall');
  while (pet.mode === 'air') yield;
  const height = pet.lastFall;
  yield* hold(pet, 'land', pet.oneShot.land, { look: false });
  if (height > 350 && pet.rng.chance(0.5)) yield* hold(pet, 'sit', pet.rng.range(1, 2.5));
}

export function* dragged(pet) {
  pet.mode = 'held';
  pet.setState('dragged');
  const g0 = pet.ctx.grab;
  const dx = Number.isFinite(g0.offsetX)?g0.offsetX:pet.x-g0.x;
  const dy = Number.isFinite(g0.offsetY)?g0.offsetY:pet.y-g0.y;
  let last = g0, vx = 0, vy = 0;
  while (pet.ctx.grab) {
    const g = pet.ctx.grab;
    // smoothed hand velocity, for the throw on release
    vx += ((g.x - last.x) / pet.dt - vx) * 0.3;
    vy += ((g.y - last.y) / pet.dt - vy) * 0.3;
    last = g;
    const p = pet.ctx.world.clamp(g.x + dx, g.y + dy);
    pet.x = p.x; pet.y = p.y;
    yield;
  }
  if (!pet.ctx.quiet) pet.brain.contact(Math.hypot(vx, vy) > 800 ? 'rough' : 'gentle');
  pet.startFalling(vx, vy);
}

export function* scared(pet, from, wasAsleep) {
  pet.facing = from.x >= pet.x ? 1 : -1;
  if (wasAsleep) yield* hold(pet, 'wake', Math.min(0.4, pet.oneShot.wake), { look: false });
  yield* hold(pet, 'scared', 0.5, { look: false });
  const away = -pet.facing;
  yield* walkTo(pet, pet.x + away * pet.rng.range(250, 600), 'run');
  pet.facing = -away; // look back at what scared her
  yield* hold(pet, 'sit', pet.rng.range(1.5, 4), { faceCursor: true });
}

export function* poked(pet, wasAsleep) {
  if (wasAsleep) {
    yield* hold(pet, 'wake', pet.oneShot.wake, { look: false });
    yield* hold(pet, 'groom', pet.rng.range(2, 4), { look: false });
    return;
  }
  pet.needs.social = Math.max(0, pet.needs.social - 0.3);
  pet.needs.boredom = Math.max(0, pet.needs.boredom - 0.15);
  yield* hold(pet, 'play', pet.rng.range(1.5, 3), { faceCursor: true });
  yield* sitWatching(pet, pet.rng.range(2, 5));
}

export function* stroked(pet) {
  pet.needs.social = Math.max(0, pet.needs.social - 0.25);
  if (pet.brain.trust < 0.3 || pet.brain.stress > 0.5) {
    pet.intentPhase = 'cautiousContact';
    yield* cueHold(pet, 'wary', 'sit', 1.5, {look:false});
    pet.intentPhase = 'settle';
    yield* hold(pet, 'idle', 1, {faceCursor:true});
    return;
  }
  pet.intentPhase = 'enjoyContact';
  // The expression layer may show affection while physics stays seated.
  const duration = pet.rng.range(2.5, 5);
  if (pet.brain.trust > 0.75 && pet.brain.stress < 0.2) {
    yield* cueHold(pet, 'delight', 'sit', 1.2, {look:false});
    yield* hold(pet, 'sit', duration - 1.2, {look:false});
  } else yield* hold(pet, 'sit', duration, {look:false});
  pet.intentPhase = 'settle';
  yield* hold(pet, 'idle', pet.rng.range(1, 2), { faceCursor: true });
}

export function* greet(pet) {
  pet.intentPhase = 'noticeReturn';
  yield* hold(pet, 'idle', pet.rng.range(0.8, 1.4), { faceCursor: true });
  const c = pet.ctx.cursor;
  if (!c || c.dist > 900 || pet.ctx.typing || pet.ctx.idleSec >= 10) return;
  // Stop short of the pointer, and approach only a reachable place on the
  // same shelf. No chasing the user across the desktop.
  const offset = Math.max(90, pet.body.w * 0.7);
  const target = c.x - Math.sign(c.x - pet.x) * offset;
  if (Math.abs(c.x - pet.x) > offset + 40 && Math.abs(c.y - pet.y) < 300 &&
      target >= pet.support.x1 && target <= pet.support.x2 && pet.brain.trust > 0.45) {
    pet.intentPhase = 'approach';
    for (let t = 0; t < 5 && pet.mode === 'ground'; t += pet.dt) {
      const cur = pet.ctx.cursor;
      if (!cur || Math.abs(cur.x - c.x) > 160 || cur.speed > 500 || pet.ctx.typing || pet.ctx.idleSec >= 10) return;
      if (stepToward(pet, target, 'walk')) break;
      yield;
    }
  }
  pet.intentPhase = 'companionship';
  yield* sitWatching(pet, pet.rng.range(3, 6));
}

// A single committed intention, with normal physical interruptions still
// taking precedence. A missing shelf aborts it rather than teleporting.
export function* restRitual(pet, target) {
  if (target === null) return;
  const src = pet.support.src;
  pet.intentPhase = 'findRest';
  if (!(yield* walkTo(pet, target))) return;
  if (pet.mode !== 'ground' || pet.support.src !== src || Math.abs(pet.x - target) > 2) return;
  pet.intentPhase = 'settle';
  yield* hold(pet, 'sit', pet.rng.range(5, 9));
  pet.intentPhase = 'groom';
  yield* hold(pet, 'groom', pet.rng.range(2.5, 4), { look: false });
  if (pet.needs.energy < 0.38 && pet.brain.hunger < 0.8) {
    pet.intentPhase = 'nap';
    yield* cueHold(pet, 'yawn', 'sit', 1, {look:false});
    yield* nap(pet, pet.rng.range(25, 55), { alreadyAsleep: true });
  } else {
    pet.intentPhase = 'relax';
    yield* hold(pet, 'idle', pet.rng.range(2, 5));
  }
}

export function* meal(pet, phase = 'eatMeal') {
  const initialHunger = pet.brain.hunger;
  const duration = pet.rng.range(8, 12);
  // Eat the portion gradually instead of becoming full after two bites.
  pet.mealRate = Math.max(0,initialHunger - 0.06) / duration;
  pet.intentPhase = phase;
  if(pet.support)pet.facing=pet.support.x2-pet.x>=pet.x-pet.support.x1?1:-1;
  pet.setState('eat');
  for (let t=0;t<duration;t+=pet.dt) {
    const progress = t/duration;
    pet.dailyCue = progress>=0.72 ? 'mealLast' : progress>=0.35 ? 'mealSmall' : null;
    yield;
  }
  pet.mealRate=null;
  pet.dailyCue = null;
  if (pet.brain.hunger<0.25) {
    pet.intentPhase = 'satisfied';
    yield* cueHold(pet, 'satisfied', 'idle', 1.5, {look:false});
  }
}

export function* selfPlay(pet) {
  const duration=pet.rng.range(3,7);
  pet.intentPhase='playInvite';
  yield* hold(pet,'play',Math.min(1.5,duration),{look:false});
  if(pet.needs.energy>0.45 && pet.brain.stress<0.3 && width(pet.support)>260) {
    const dir=pet.support.x2-pet.x > pet.x-pet.support.x1 ? 1 : -1;
    const target=pet.x+dir*Math.min(100,(width(pet.support)-40)/2);
    pet.intentPhase='playMove';
    if(!(yield* walkTo(pet,target)))return false;
  }
  pet.intentPhase='playFinish';
  // The roll is a single 1.2 s gesture, not a long frozen last pose.
  yield* hold(pet,'play',1.2,{look:false});
  pet.intentPhase='playContinue';
  yield* hold(pet,'play',Math.max(0,duration-2.7),{look:false});
  pet.intentPhase='playRest';
  if(pet.brain.mood==='cheerful' && pet.brain.stress<0.2 && pet.time>=pet.delightUntil){
    pet.delightUntil=pet.time+180;
    yield* cueHold(pet,'delight','sit',1.2,{look:false});
    yield* hold(pet,'sit',0.8,{look:false});
  }else yield* hold(pet,'sit',2,{look:false});
}

// A goal remains in world coordinates, not glued to the pet's sprite.
function tripAllowed(p,c,o){
  return !!o&&p.encounters.object===o&&p.mode==='ground'&&p.support?.src===o.src&&
    p.support.y===o.y&&p.time<o.until&&!c.quiet&&!c.grab&&!c.pointerDown&&
    p.needs.energy>.28&&p.brain.hunger<.8&&p.brain.stress<.4;
}
export function* butterflyTrip(p){
  const o=p.encounters.object;
  if(!tripAllowed(p,p.ctx,o))return;
  const dir=Math.sign(o.x-p.x)||1;
  const target=o.x-dir*Math.max(65,p.body.w*.48);
  if(target<p.support.x1||target>p.support.x2)return;
  p.intentPhase='spotButterfly';
  p.facing=dir;
  p.setState('idle');
  for(let t=0;t<.7;t+=p.dt){if(!tripAllowed(p,p.ctx,o))return;yield;}
  p.intentPhase='approachButterfly';
  for(let t=0;;t+=p.dt){
    if(!tripAllowed(p,p.ctx,o)||t>=8||target<p.support.x1||target>p.support.x2)return;
    if(stepToward(p,target,'walk'))break;
    yield;
  }
  p.intentPhase='watchButterfly';
  p.setState('idle');
  p.facing=dir;
  const before=p.habits.measure('butterfly',p);
  for(let t=0;t<10;t+=p.dt){
    if(!tripAllowed(p,p.ctx,o))return;
    p.needs.curiosity=Math.max(0,p.needs.curiosity-.025*p.dt);
    yield;
  }
  if(!tripAllowed(p,p.ctx,o))return;
  p.habits.complete('butterfly',before,p);
  p.encounters.clear();
  p.intentPhase='returnFromTrip';
  const home=p.brain.favorite(p.support);
  if(home!==null&&p.needs.energy<.6&&Math.abs(home-p.x)<650){
    for(let t=0;t<12;t+=p.dt){
      if(p.ctx.quiet||p.mode!=='ground'||p.support.src!==o.src||home<p.support.x1||home>p.support.x2||p.brain.hunger>=.8||p.brain.stress>=.4)return;
      if(stepToward(p,home,'walk'))break;
      yield;
    }
  }
  p.intentPhase='tripRest';
  p.setState('sit');
  for(let t=0;t<4;t+=p.dt){if(p.ctx.quiet||p.brain.hunger>=.8)return;yield;}
  if(p.needs.energy<.38&&p.brain.hunger<.65&&!p.ctx.quiet)yield* nap(p,30);
}

function companyAllowed(p,c){
  const cur=c.cursor;
  return p.mode==='ground'&&p.support?.kind==='floor'&&!p.asleep&&!c.quiet&&!c.typing&&
    !c.pointerDown&&!c.hovered&&!c.grab&&c.idleSec<30&&cur&&cur.speed<150&&
    cur.dist<800&&Math.abs(cur.y-p.y)<300&&p.brain.trust>.7&&p.brain.stress<.25&&
    p.brain.hunger<.65&&p.needs.energy>.35&&p.brain.attentionDebt<.3;
}
export function* companionship(p){
  if(!companyAllowed(p,p.ctx))return;
  const c=p.ctx.cursor,src=p.support.src;
  const offset=Math.max(150,p.body.w);
  const dir=Math.sign(c.x-p.x)||1,target=c.x-dir*offset;
  const valid=()=>companyAllowed(p,p.ctx)&&p.support.src===src&&
    Math.abs(p.ctx.cursor.x-c.x)<100&&Math.abs(p.ctx.cursor.y-c.y)<100;
  if(Math.abs(c.x-p.x)>offset+30&&target>=p.support.x1&&target<=p.support.x2){
    p.intentPhase='visitApproach';
    for(let t=0;t<6;t+=p.dt){
      if(!valid()||target<p.support.x1||target>p.support.x2)return;
      if(stepToward(p,target,'walk'))break;
      yield;
    }
  }
  p.intentPhase='quietCompany';
  p.setState('sit');
  const before=p.needs.social;
  const duration=p.continuity.companyDuration();
  for(let t=0;t<duration;t+=p.dt){
    if(!valid()||Math.abs(p.ctx.cursor.x-p.x)<offset*.7)return;
    p.facing=Math.sign(c.x-p.x)||p.facing;
    p.needs.social=Math.max(0,p.needs.social-.012*p.dt);
    yield;
  }
  if(valid())p.continuity.learnCompany((before-p.needs.social)/.12);
}

// --- the table ------------------------------------------------------------------

const width = s => (s ? s.x2 - s.x1 : 0);

export const ACTIONS = [
  {
    name: 'idle', cooldown: 0, interruptible: true,
    score: p => 0.22 + 0.2 * p.persona.laziness,
    *run(p) { yield* hold(p, 'idle', p.rng.range(2, 7)); },
  },
  {
    name: 'wander', cooldown: 3, interruptible: true,
    can: p => width(p.support) > 150,
    score: (p, c) => 0.3 + 0.35 * p.needs.boredom + 0.2 * p.needs.energy * c.alert - 0.15 * p.persona.laziness,
    *run(p) {
      const s = p.support, dist = p.rng.range(120, 600);
      let dir = p.rng.chance(0.5) ? 1 : -1;
      if (p.x + dir * dist > s.x2 || p.x + dir * dist < s.x1) dir = -dir;
      if(!(yield* walkTo(p, p.x + dir * dist)))return false;
      yield* hold(p, 'idle', p.rng.range(0.5, 2));
    },
  },
  {
    name: 'sit', cooldown: 8, interruptible: true,
    score: (p, c) => 0.12 + 0.25 * (1 - p.needs.energy) + 0.3 * p.persona.laziness + 0.15 * (1 - c.alert),
    *run(p) {
      const duration=p.rng.range(4,14);
      yield* hold(p,'sit',p.brain.mood==='cautious'?duration+8:duration);
    },
  },
  {
    name: 'returnToRest', cooldown: 100,
    can: p => {
      const x = p.brain.favorite(p.support);
      return x !== null && Math.abs(x - p.x) > 100 && Math.abs(x - p.x) <= 1500
        && (p.needs.energy < 0.5 || p.brain.stress > 0.35);
    },
    score: p => 0.24 + 0.40 * (1 - p.needs.energy) + 0.45 * p.brain.stress,
    *run(p) {
      yield* restRitual(p, p.brain.favorite(p.support));
    },
  },
  {
    name: 'nap', cooldown: 60,
    can: (p, c) => p.needs.energy < 0.55 || c.alert < 0.5,
    score: (p, c) => 0.9 * (1 - p.needs.energy) + 0.7 * (1 - c.alert) - 0.3 + 0.1 * p.persona.laziness
      - (!p.safeRest() && p.dropOptions().length ? 0.18 : 0),
    *run(p, c) {
      const secs = c.night
        ? c.idleSec>=600?p.rng.range(300,900):p.rng.range(45,120)
        : p.rng.range(30, 90) * (0.6 + p.persona.laziness) * (1.5 - c.alert);
      yield* nap(p, secs);
    },
  },
  {
    name: 'zoomies', cooldown: 40,
    can: p => p.needs.energy > 0.45 && width(p.support) > 400,
    score: (p, c) => 0.5 * p.needs.energy * c.alert + 0.35 * p.needs.boredom
      + 0.25 * p.persona.playfulness - 0.35 * p.persona.laziness,
    *run(p) {
      const s = p.support;
      const toLeft = p.x - s.x1 > s.x2 - p.x;
      const far = toLeft ? s.x1 + p.rng.range(0, 120) : s.x2 - p.rng.range(0, 120);
      yield* walkTo(p, far, 'run');
      if (p.rng.chance(0.5)) {
        yield* hold(p, 'idle', p.rng.range(0.3, 0.8));
        yield* walkTo(p, p.x + (toLeft ? 1 : -1) * p.rng.range(200, 500), 'run');
      }
      yield* hold(p, 'idle', p.rng.range(1, 2.5));
    },
  },
  {
    name: 'explore', cooldown: 60,
    can: p => p.climbOptions().length > 0,
    score: p => 0.1 + 0.7 * p.needs.curiosity + 0.2 * p.needs.boredom + 0.25 * p.persona.curiosity
      - (p.needs.energy < 0.25 ? 0.3 : 0)
      + (p.needs.energy > 0.35 ? 0.18 * p.persona.curiosity *
        p.climbOptions().reduce((best, t) => Math.max(best, p.novelty.interest(t.shelf.src, p.time)), 0) : 0),
    *run(p) {
      const target = p.pickClimb();
      const goal = p.expedition();
      p.intentPhase = 'investigate';
      if (goal !== null) {
        if (!(yield* climbExpedition(p, goal))) return false;
      } else if (!target || !(yield* climb(p, target))) return false;
      p.intentPhase = 'survey';
      if(!(yield* walkTo(p, (p.support.x1 + p.support.x2) / 2 + p.rng.range(-60, 60))))return false;
      if (p.persona.curiosity > 0.55 && p.brain.stress < 0.35)
        yield* cueHold(p, 'sniff', 'idle', 1, {look:false});
      const src=p.support.src;
      const stable=p.safeRest();
      const duration=stable?p.rng.range(12,24):p.rng.range(2,6);
      p.intentPhase='lookout';
      p.setState('sit');
      for(let t=0;t<duration;t+=p.dt){
        if(p.mode!=='ground'||p.support.src!==src)return false;
        if((stable&&!p.safeRest())||p.brain.hunger>.75||p.brain.stress>.45)break;
        p.needs.curiosity=Math.max(0,p.needs.curiosity-.012*p.dt);
        p.attend(false);
        yield;
      }
    },
  },
  {
    name: 'jump', cooldown: 60,
    can: p => p.needs.energy > 0.35 && p.brain.stress < 0.45 && p.brain.hunger < 0.75 &&
      (p.jumpTargets().length > 0 || (width(p.support) > 260 &&
        p.persona.playfulness > 0.55 && p.needs.boredom > 0.55 && p.needs.energy > 0.55)),
    score: (p, c) => 0.08 + 0.38 * p.needs.curiosity + 0.25 * p.needs.boredom
      + 0.25 * p.persona.playfulness + 0.2 * p.needs.energy * c.alert
      - 0.15 * p.persona.laziness,
    *run(p) {
      const target = p.pickJump();
      if (target) {
        if (!(yield* jumpTo(p, target))) return;
      } else {
        // Nothing to jump onto: hop along the shelf for the fun of it.
        const s = p.support, reach = p.rng.range(120, 260);
        const dir = p.x + reach < s.x2 ? 1 : p.x - reach > s.x1 ? -1 : 0;
        if (!dir) return;
        p.facing = dir;
        yield* hold(p, 'jump', 0.2, { look: false });
        yield* leap(p, (dir * reach) / HOP_TIME, HOP_VY);
      }
      yield* hold(p, p.rng.chance(0.5) ? 'idle' : 'sit', p.rng.range(1, 4));
    },
  },
  {
    name: 'descend', cooldown: 8,
    can: p => !!p.support && p.support.kind !== 'floor' && p.dropOptions().length > 0,
    // The floor is home: the longer she stays up, the more she wants down.
    score: p => 0.25 + Math.min((p.time - p.shelfSince) / (p.safeRest()?150:45), 0.9) + 0.25 * p.needs.boredom
      + (!p.safeRest() ? 0.35 * Math.max(0, 0.65 - p.needs.energy) : 0),
    *run(p) {
      // Step off the edge with a hop rather than walking into thin air.
      const edge = p.rng.pick(p.dropOptions());
      const dir = edge >= p.x ? 1 : -1;
      yield* walkTo(p, edge - dir * 12);
      if (p.mode !== 'ground') return;
      p.facing = dir;
      yield* hold(p, 'jump', 0.15, { look: false });
      yield* leap(p, dir * p.rng.range(90, 220), -p.rng.range(150, 300));
    },
  },
  {
    name: 'groom', cooldown: 35, interruptible: true,
    score: p => 0.15 + 0.1 * p.needs.boredom,
    // At 4 fps a wash cycle takes a second and a quarter: two or three of
    // them is plenty, longer starts to look like a stuck loop.
    *run(p) { yield* hold(p, 'groom', p.rng.range(2.5, 4.5), { look: false }); },
  },
  {
    name: 'eat', cooldown: 50,
    can: p => p.brain.hunger > 0.22 && p.safeRest(),
    score: (p, c) => 0.18 + 1.4 * p.brain.hunger + 0.15 * (1 - p.needs.energy) * c.alert,
    *run(p) { yield* meal(p); },
  },
  {
    name: 'play', cooldown: 25,
    can: p => p.needs.energy > 0.3 && p.brain.hunger < 0.8 && p.brain.stress < 0.65,
    score: (p, c) => 0.45 * p.needs.boredom + 0.25 * p.needs.energy + 0.3 * p.persona.playfulness - 0.2
      + (c.cursor && c.cursor.dist < 400 ? 0.1 + 0.2 * p.needs.social : 0),
    *run(p) { yield* selfPlay(p); },
  },
  {
    // Once she decides to get in the way she sticks with it: swapping this
    // out halfway is what made her look reluctant.
    name: 'pester', cooldown: 35,
    can: (p, c) => !!c.typing && c.idleSec < 10 && p.brain.attentionDebt < 0.65,
    score: (p, c) => 0.55 + 0.4 * p.needs.social + 0.3 * p.needs.boredom
      + 0.25 * p.persona.playfulness - 0.2 * p.persona.shyness
      + (c.typing.kind === 'caret' ? 0.45 : c.typing.kind === 'field' ? 0.35 : 0.1),
    *run(p) { yield* pester(p); },
  },
  {
    name: 'watchCursor', cooldown: 6, interruptible: true,
    can: (p, c) => c.cursor && c.cursor.dist < 700 && p.cursorInterest > 0.8,
    score: p => 0.25 + 0.35 * p.needs.curiosity + 0.35 * p.needs.social + 0.1 * Math.min(p.cursorInterest, 3),
    *run(p) { yield* sitWatching(p, p.rng.range(4, 12)); },
  },
  {
    name: 'approachCursor', cooldown: 12, interruptible: true,
    can: (p, c) => c.cursor && c.cursor.dist > 250 && c.cursor.dist < 1400 && p.cursorInterest > 1
      && Math.abs(c.cursor.y - p.y) < 500 && width(p.support) > 150,
    score: p => 0.2 + 0.5 * p.needs.social + 0.35 * p.needs.curiosity
      + 0.08 * Math.min(p.cursorInterest, 4) - 0.2 * p.persona.shyness,
    *run(p) {
      for (let t = 0; t < 12 && p.mode === 'ground'; t += p.dt) {
        const cur = p.ctx.cursor;
        if (!cur || Math.abs(cur.x - p.x) < 120) break;
        if (stepToward(p, cur.x - Math.sign(cur.x - p.x) * 110, 'walk')) break;
        yield;
      }
      yield* sitWatching(p, p.rng.range(3, 8));
    },
  },
  {
    name:'butterflyTrip',cooldown:120,
    can:(p,c)=>tripAllowed(p,c,p.encounters.object)&&p.needs.curiosity>.4&&p.needs.energy>.4&&
      Math.abs(p.encounters.object.x-p.x)>80&&Math.abs(p.encounters.object.x-p.x)<450,
    score:p=>.65+.65*p.needs.curiosity+.15*p.persona.curiosity+p.habits.bias('butterfly'),
    *run(p){yield* butterflyTrip(p);},
  },
  {
    name:'companionship',cooldown:180,
    can:(p,c)=>companyAllowed(p,c)&&p.needs.social>.4&&p.cursorInterest>1&&c.cursor.dist>150,
    score:p=>.35+.7*p.needs.social+.2*p.brain.trust-.2*p.persona.shyness,
    *run(p){yield* companionship(p);},
  },
];
