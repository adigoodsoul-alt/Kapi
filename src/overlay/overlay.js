// The overlay: where the four layers meet.
//
// sensors (from the main process) -> world -> behaviour -> renderer.
// This file wires them together and owns the clock; it contains no rules of
// its own beyond how often to redraw.

import { World } from '../world/world.js';
import { Pet } from '../behavior/pet.js';
import { FixedLoop } from '../loop.js';
import { STILL_STATES } from '../behavior/states.js';
import { expression } from '../behavior/expression.js';
import { Animator } from '../render/animator.js';
import { SpriteBank } from '../render/sprites.js';
import { Renderer } from '../render/renderer.js';
import { MotionClock, motionHint, moodHint } from '../render/motion.js';
import {livingHint,propHint,encounterProp} from '../render/props.js';
import {EmotionClock} from '../render/emotions.js';
import {TurnClock} from '../render/turn-clock.js';
import {PointerGesture} from './pointer-gesture.js';
import {AnimationStats} from '../render/animation-stats.js';
import {fitPresentation,fitLayer} from '../render/visual-bounds.js';
import {CueClock} from '../render/cue-clock.js';

const api = window.kapi;
const renderer = new Renderer(document.getElementById('scene'));
const bank = new SpriteBank();
const animator = new Animator();
const motion = new MotionClock();
const emotions = new EmotionClock();
const turns = new TurnClock();
const cues=new CueClock();
const hand=new PointerGesture();
const stats=new AnimationStats();
let nextStats=0;

let world = null, pet = null, loop = null;
let scale = 3, debug = false;
let layout = { monitors: [], overlay: { x: 0, y: 0, w: 0, h: 0 } };
let sense = { cursor: null, idleSec: 0, hour: new Date().getHours(), click: null };
let windows = [], icons = [], typing = null;
let press = null, grab = null, poke = false, click = null, hovered = false;
let hitBox = null, lastKey = '', lastT = 0, lastRate = null;
let visualOffset={x:0,y:0};
let reportedReady = false;
let quiet = false;
let nextMemory = 0, lastTrust = null;

const dpr = () => window.devicePixelRatio || 1;
const toWorld = e => ({ x: layout.overlay.x + e.clientX * dpr(), y: layout.overlay.y + e.clientY * dpr() });

function applyLayout(next) {
  layout = next;
  renderer.origin = { x: layout.overlay.x, y: layout.overlay.y };
  renderer.resize(Math.round(innerWidth * dpr()), Math.round(innerHeight * dpr()));
  const c = renderer.canvas;
  c.style.width = `${innerWidth}px`;
  c.style.height = `${innerHeight}px`;
  if(bank.set)updateBodyScale(bank.set);
  rebuildWorld();
  lastKey = '';
}

function updateBodyScale(set){
  scale=set.scale*Math.max(1,Math.round(dpr()));
  const size=bank.bodySize(scale);
  world.body.w=pet.body.w=size.w;
  world.body.h=pet.body.h=size.h;
}

function rebuildWorld() {
  world.update({
    monitors: layout.monitors, overlay: layout.overlay, windows, icons,
    caret: typing && (typing.kind === 'caret' || typing.kind === 'field') ? typing : null,
  });
}

// Frame size of the sprites decides how big the body is in the simulation.
function applySprites({ set, baseUrl, version }) {
  return bank.apply(set, baseUrl, version).then(applied => {
    if (!applied) return;
    animator.apply(set, a => !!bank.image(a));
    motion.reset();
    emotions.reset();
    turns.reset();
    cues.reset();
    updateBodyScale(set);
    // How long a one-shot state should last: taken from the animation, so a
    // longer drawing stretches the state by itself. A group lasts as long as
    // its slowest variant, so no variant gets cut off.
    const secs = name => {
      const a = set.animations[name];
      if (!a) return null;
      if (a.variants) {
        const lengths = a.variants.map(v => secs(v.name)).filter(Boolean);
        return lengths.length ? Math.max(...lengths) : null;
      }
      return a.loop ? null : a.frames / a.fps;
    };
    pet.oneShot.wake = secs('wake') ?? 0.8;
    pet.oneShot.land = secs('land') ?? 0.35;
    rebuildWorld();
    lastKey = '';
    if (!loop) {
      pet.spawn(world);
      loop = new FixedLoop(step);
      lastT = performance.now();
      requestAnimationFrame(frame);
    }
  });
}

api.onInit(init => {
  world = new World({ w: 180, h: 100 });
  pet = new Pet({ personality: init.personality, memory: init.memory, seed: init.seed, body: { w: 180, h: 100 } });
  debug = init.debug;
  applyLayout({ monitors: init.monitors, overlay: init.overlay });
  applySprites(init.sprites);
});

api.onSprites(s => { if (pet) applySprites(s); });
api.onLayout(l => { if (pet) applyLayout(l); });
api.onDebug(on => { debug = on; renderer.clearAll(); lastKey = ''; });
function syncHand(){press=hand.press;grab=hand.grab;}
function cancelHand(){hand.cancel();syncHand();}
function beginHand(point){
  if(quiet||!pet)return;
  // The press starts from the displayed anchor, including edge correction,
  // so acquiring the body does not undo that correction under the cursor.
  if(hand.begin(point,performance.now(),{x:pet.x+visualOffset.x,y:pet.y+visualOffset.y})){
    sense.cursor={...sense.cursor,...point};
    syncHand();
    click=null;
    api.capture(true);
  }
}
function releaseHand(point){
  const result=hand.release(point,performance.now());
  syncHand();
  if(!result)return;
  if(result.pat)poke=true;
  api.capture(false);
}
api.onCancelCapture(cancelHand);
api.onNativePress(beginHand);
api.onNativeRelease(releaseHand);

api.onSense(s => {
  if ('quiet' in s && quiet !== s.quiet) {
    quiet = s.quiet;
    cancelHand();
    poke = false;
    click = null;
    hovered = false;
    hitBox = null;
    lastKey = '';
  }
  if (s.cursor) sense.cursor = s.cursor;
  if (s.idleSec !== undefined) sense.idleSec = s.idleSec;
  if (s.hour !== undefined) sense.hour = s.hour;
  if (s.click&&!press) click = s.click;
  if (s.windows) { windows = s.windows; if (s.monitors) layout.monitors = s.monitors; if (world) rebuildWorld(); }
  if (s.icons) { icons = s.icons; if (world) rebuildWorld(); }
  if ('typing' in s) { typing = s.typing; if (world) rebuildWorld(); }
  if ('hover' in s) hovered = s.hover; // the cursor is resting on her
});

function step(dt) {
  pet.step(dt, {
    world, hour: sense.hour, idleSec: sense.idleSec, cursor: sense.cursor,
    grab, poke, click, typing, hovered, contactBox:hitBox, pointerDown: !!press, quiet,
  });
  motion.sample(pet);
  poke = false;
  click = null;
  // Persist aggregates, not sensor snapshots or event history.
  if (pet.time >= nextMemory || pet.brain.trust !== lastTrust) {
    nextMemory = pet.time + 10;
    lastTrust = pet.brain.trust;
    api.memory(pet.memorySnapshot());
  }
}

// A bug in the simulation must not leave her frozen on screen forever: report
// it, put her back on her feet and keep the loop running.
let failures = 0;
function reportFailure(where, err) {
  failures++;
  if (failures <= 5 || failures % 100 === 0) {
    api.log(`сбой в ${where} (${failures}-й): ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err}`);
  }
  if (!pet) return;
  pet.endScript();
  pet.intentPhase = null;
  pet.dailyCue = null;
  pet.rare.active = null;
  pet.micro.active = null;
  pet.mealRate = null;
  pet.encounters.clear();
  pet.airborne = false;
  if (pet.mode !== 'ground') pet.startFalling();
}

addEventListener('error', e => reportFailure('окне', e.error || e.message));
addEventListener('unhandledrejection', e => reportFailure('промисе', e.reason));

function frame() {
  try {
    tick();
  } catch (e) {
    reportFailure('шаге симуляции', e);
  }
  schedule();
}

function tick() {
  const now = performance.now();
  const elapsed = (now - lastT) / 1000;
  lastT = now;

  // Holding still for a moment counts as grabbing her, not poking.
  if(press&&sense.cursor){hand.update(sense.cursor,now);syncHand();}

  const alpha = loop.advance(elapsed);
  const hint = cues.sample(pet,livingHint(pet,motionHint(pet, bank.set) || expression(pet) || moodHint(pet,bank.set),bank),bank.set);
  const baseView = animator.update(pet.state, pet.stateSerial, elapsed,
    hint && bank.image(bank.set?.animations?.[hint]) ? hint : null,
    {distance:motion.distance,scale});
  const turnAnim=bank.set?.visualFinal4&&pet.state==='idle'?bank.set.animations.turn_stand:
    bank.set?.visualFinal3?bank.set.animations.turn_sit:null;
  const {view,facing}=turns.sample(pet,baseView,bank.image(turnAnim)?turnAnim:null,quiet,
    !!press||hovered||!!grab);
  const anchorX = Math.round(pet.prevX + (pet.x - pet.prevX) * alpha);
  const anchorY = Math.round(pet.prevY + (pet.y - pet.prevY) * alpha);

  const frameBox=bank.box(view.anim,view.frame);
  const {x,y}=fitPresentation(view.anim,bank.envelope(view.anim),anchorX,anchorY,facing,scale,
    world.areas,pet.mode==='held');
  visualOffset={x:x-anchorX,y:y-anchorY};
  const prop=fitLayer(propHint(pet,view,quiet,frameBox,bank.set?.visualFinal2),x,y,facing,scale,world.areas);
  const encounter=fitLayer(encounterProp(pet,quiet),x,y,facing,scale,world.areas);
  const effects=emotions.sample(pet,view,frameBox,quiet,bank.set?.emotionEffects,bank.set?.visualFinal3)
    .map(e=>fitLayer(e,x,y,facing,scale,world.areas));
  const available=!!bank.image(view.anim);
  stats.sample(available?view.anim.name:null,
    available?[prop,encounter].filter(Boolean).map(p=>p.key.split(':')[0]):[],elapsed,!quiet,
    available?effects.map(e=>e.key.split(':')[0]):[]);
  if(pet.time>=nextStats){
    nextStats=pet.time+5;
    api.animationStats({...stats.drain(),activities:pet.activityStats.drain()});
  }
  const layerKey=e=>e?e.key+':'+(e.worldX??'')+':'+(e.worldY??''):'';
  const key = `${view.anim ? view.anim.name : view.missing}:${view.frame}:${Math.round(x)}:${Math.round(y)}:${facing}:${debug}:${layerKey(prop)}:${layerKey(encounter)}:${effects.map(layerKey).join(',')}`;
  if (key !== lastKey) {
    lastKey = key;
    if (debug) { renderer.clearAll(); renderer.drawWorld(world); } else renderer.clear();
    const box = renderer.drawPet(view, x, y, facing, scale, bank, prop, encounter,effects);
    if (!reportedReady) {
      reportedReady = true;
      api.ready();
    }
    // The main process only needs the box to know when the cursor is on her.
    if (!quiet && (!hitBox || Math.abs(box.x - hitBox.x) > 3 || Math.abs(box.y - hitBox.y) > 3
      || box.w !== hitBox.w || box.h !== hitBox.h)) {
      hitBox = box;
      api.hit(box);
    }
  }

  document.body.classList.toggle('holding', !!(press && press.moved));
}

// Redraw rate is capped independently of the monitor: the simulation runs at
// a fixed 60 Hz either way, and a sleeping pet does not need 144 frames.
function schedule() {
  const still = STILL_STATES.has(pet.state) && !grab;
  const fps = pet.asleep ? 8 : still ? 20 : 40;
  const rate = pet.asleep ? 'sleep' : 'active';
  if (rate !== lastRate) { lastRate = rate; api.rate(rate); }
  setTimeout(frame, 1000 / fps);
}

addEventListener('resize', () => { if (pet) applyLayout(layout); });

addEventListener('mousedown', e => {
  if (quiet || e.button !== 0 || !pet) return;
  const p=toWorld(e);
  if(!hitBox||p.x<hitBox.x||p.x>hitBox.x+hitBox.w||p.y<hitBox.y||p.y>hitBox.y+hitBox.h)return;
  beginHand(p);
});

addEventListener('mousemove', e => {
  if (!press) return;
  const point=toWorld(e);
  sense.cursor={...sense.cursor,...point};
  hand.update(point,performance.now());syncHand();
});

addEventListener('mouseup', e => {
  if (e.button !== 0 || !press) return;
  releaseHand(toWorld(e));
});
