// The pet: body, physics, interrupts and action choice. Knows nothing about
// canvas or sprites; its output is state + position + facing.
//
// One call to step() advances the simulation by a fixed dt. Everything that
// happens depends only on (seed, inputs per step), never on frame rate.

import { makeRng } from './rng.js';
import { alertness, isNight } from './rhythm.js';
import { initialNeeds, updateNeeds } from './needs.js';
import { ACTIONS, fall, dragged, scared, poked, nap, stroked, greet } from './actions.js';
import { Brain } from './brain.js';
import { StrokeGesture, Presence } from './interaction.js';
import { Novelty } from './novelty.js';
import { Habits } from './habits.js';
import { RareEvents } from './rare.js';
import { MicroEvents } from './micro.js';
import { ActivityStats } from './activity-stats.js';
import { Encounters } from './encounters.js';
import { Continuity } from './continuity.js';
import { TerrainMemory, planClimbRoute } from '../world/navigation.js';

export const GRAVITY = 2600;
const MAX_FALL_SPEED = 2400;
const MAX_THROW = 1600;
const MAX_CLIMB = 750;
// How far a deliberate jump can take her, in pixels.
const JUMP_RISE = 260;
const JUMP_RUN = 560;
const JUMP_VX = 900;

// Interrupt priorities; ordinary actions run at 0.
const PRIORITY = { dragged: 100, fall: 90, scared: 50, poked: 40, stroked: 35, nightSleep: 30, greet: 10 };

export class Pet {
  constructor({ personality, memory, seed, body = { w: 180, h: 100 }, oneShot = {} } = {}) {
    this.persona = personality || { shyness: 0.5, laziness: 0.5, curiosity: 0.5, playfulness: 0.5 };
    this.rng = makeRng(seed ?? this.persona.seed ?? 1);
    this.body = body;
    this.oneShot = { wake: 0.8, land: 0.35, ...oneShot };
    this.needs = initialNeeds(this.rng);
    this.brain = new Brain(memory);
    this.habits = new Habits(this.brain.memory.habits);
    this.rare = new RareEvents(seed ?? this.persona.seed ?? 1);
    this.micro = new MicroEvents(seed ?? this.persona.seed ?? 1);
    this.activityStats = new ActivityStats();
    this.encounters = new Encounters(seed ?? this.persona.seed ?? 1);
    this.continuity = new Continuity();
    this.stroke = new StrokeGesture();
    this.handUntil = -Infinity;
    this.handStarted = null;
    this.presence = new Presence();
    this.novelty = new Novelty();
    this.terrain = new TerrainMemory();
    this.intentPhase = null;
    this.dailyCue = null;
    this.mealRate = null;
    this.delightUntil = 0;

    this.x = 0; this.y = 0; this.prevX = 0; this.prevY = 0;
    this.vx = 0; this.vy = 0; this.facing = 1;
    this.mode = 'air';        // ground | air | climb | held
    this.support = null;      // shelf under the feet in ground mode
    this.supportOx = 0;
    this.state = 'fall'; this.stateSerial = 0; this.stateTime = 0;
    this.asleep = false; this.wokeAt = -Infinity;

    this.time = 0; this.dt = 0; this.ctx = null;
    this.script = null;       // { name, gen, priority, action, score }
    this.cooldowns = {}; this.recent = []; this.nextReconsider = 0;
    this.activityLast={};

    this.habituation = 0; this.scareUntil = 0;
    this.lastCursorNear = -Infinity; this.cursorInterest = 0; this.lookTimer = 0;
    this.fallFrom = 0; this.lastFall = 0; this.airborne = false; // flying on purpose
    this.shelfSince = 0; this.shelfSrc = null; this.visited = [];
    this.cache = null;
  }

  get speedMul() { return 1.15 - 0.3 * this.persona.laziness; }
  memorySnapshot(){return {...this.brain.snapshot(),habits:this.habits.snapshot()};}

  // Put the pet on a random floor (or where asked).
  spawn(world, x) {
    const floors = world.floors();
    if (!floors.length) {
      const p = world.clamp(x ?? 0, 0);
      this.x = p.x; this.y = p.y; this.startFalling();
    } else {
      const f = this.rng.pick(floors);
      this.x = Math.min(Math.max(x ?? this.rng.range(f.x1, f.x2), f.x1), f.x2);
      this.y = f.y;
      this.standOn(f);
      this.setState('idle');
    }
    this.prevX = this.x; this.prevY = this.y;
  }

  setState(s) {
    if (s === this.state) return;
    this.state = s;
    this.stateSerial++;
    this.stateTime = 0;
  }

  standOn(shelf) {
    this.mode = 'ground';
    this.support = shelf;
    this.supportOx = shelf.ox;
    this.vx = this.vy = 0;
    if (shelf.src !== this.shelfSrc) {
      this.novelty.visit(shelf.src);
      this.shelfSrc = shelf.src;
      this.shelfSince = this.time;
      this.visited = [shelf.src, ...this.visited.filter(s => s !== shelf.src)].slice(0, 6);
    }
  }

  startFalling(vx = 0, vy = 0) {
    this.mode = 'air';
    this.support = null;
    this.vx = Math.max(-MAX_THROW, Math.min(MAX_THROW, vx));
    this.vy = Math.max(-MAX_THROW, Math.min(MAX_THROW * 0.5, vy));
    this.fallFrom = this.y;
  }

  // input: { world, hour, idleSec, cursor:{x,y,vx,vy}|null, grab:{x,y}|null,
  //          poke: bool (clicked on the pet), click:{x,y}|null (click elsewhere) }
  step(dt, input) {
    const world = input.world;
    this.dt = dt;
    this.time += dt;
    this.stateTime += dt;
    this.prevX = this.x; this.prevY = this.y;
    this.cache = null;

    const c = (this.ctx = this.context(input));
    this.habits.observe(c,dt);
    this.continuity.observe(dt,c.quiet);
    if(c.quiet&&this.script)this.script.previous=null;
    this.followSupport(world);
    this.novelty.observe(world.shelves, this.time);
    this.terrain.observe(world.shelves, this.time);
    this.senseCursor(c, dt);
    this.senseHand(c);
    this.brain.tick(this, dt);
    if (c.quiet) {
      this.presence.armed = false;
      this.presence.until = -Infinity;
    } else this.presence.sample(c.idleSec, this.time);
    c.stroke = this.stroke.sample(this, c);
    updateNeeds(this.needs, {
      state: this.state, asleep: this.asleep, persona: this.persona, alert: c.alert,
      cursorNear: this.time - this.lastCursorNear < 0.5,
      sinceCursorNear: this.time - this.lastCursorNear,
      exploring: this.mode === 'climb',
    }, dt);
    this.interrupts(c);
    this.encounters.tick(this);
    this.think(c);
    this.physics(world, dt);
    this.keepInBounds(world);
    const rareWasActive=!!this.rare.active;
    this.rare.tick(this,dt);
    if(rareWasActive&&!this.rare.active)
      this.micro.next=Math.max(this.micro.next,this.time+5);
    this.micro.tick(this);
  }

  context(input) {
    const hour = input.hour ?? 12;
    let cursor = null;
    const quiet = !!input.quiet;
    if (input.cursor && !quiet) {
      const cur = input.cursor;
      cursor = {
        ...cur,
        dist: Math.hypot(cur.x - this.x, cur.y - (this.y - this.body.h / 2)),
        speed: Math.hypot(cur.vx || 0, cur.vy || 0),
      };
    }
    const b=input.contactBox;
    const contactBox=!quiet&&b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>0&&b.h>0?b:null;
    // The rendered box can be different from the legacy physics body.
    // Use the locally available geometry without waiting for IPC hover.
    const hovered=contactBox&&cursor?cursor.x>=contactBox.x&&cursor.x<=contactBox.x+contactBox.w&&
      cursor.y>=contactBox.y&&cursor.y<=contactBox.y+contactBox.h:!!input.hovered;
    return {
      world: input.world, hour, alert: Math.max(0,Math.min(1,alertness(hour)+
        (quiet||isNight(hour)?0:this.habits.alertAdjustment(hour)))), night: isNight(hour),
      idleSec: input.idleSec ?? 0, cursor, grab: quiet ? null : input.grab || null,
      poke: !quiet && !!input.poke, click: quiet ? null : input.click || null,
      typing: quiet ? null : input.typing || null, hovered: !quiet && hovered,contactBox,
      pointerDown: !!input.pointerDown || !!cursor?.buttons,
      handPressed:!quiet&&!!input.pointerDown,
      quiet,
    };
  }

  // Stay glued to the shelf: ride a moving window, fall if it is gone.
  followSupport(world) {
    if (this.mode !== 'ground') return;
    const src = this.support.src;
    const any = world.shelves.find(s => s.src === src);
    if (any) this.x += any.ox - this.supportOx;
    const s = any && world.findSupport(src, this.x);
    if (s) {
      // A caret that jumped to another field is not a shelf that moved:
      // she is left standing in the air and drops.
      if (s.kind === 'caret' && Math.abs(s.y - this.y) > 80) return this.startFalling();
      this.support = s;
      this.supportOx = s.ox;
      this.y = s.y;
    } else {
      this.startFalling();
    }
  }

  senseCursor(c, dt) {
    this.habituation = Math.max(0, this.habituation - dt * 0.02);
    const cur = c.cursor;
    if (cur && cur.dist < 450) this.lastCursorNear = this.time;
    // Interest builds while the cursor lingers or creeps closer slowly.
    const lingering = cur && cur.speed < 300 && (cur.dist < 300 || (cur.dist < 900 && cur.speed > 5));
    this.cursorInterest = Math.max(0, Math.min(5, this.cursorInterest + (lingering ? dt : -0.5 * dt)));
  }

  // Give a gentle hand a short opportunity to stroke before facing or
  // autonomous movement can move the body away from the pointer.
  senseHand(c) {
    const resting=['idle','sit','groom','walk'].includes(this.state);
    const safe=!c.quiet&&!c.grab&&!c.pointerDown&&!c.poke&&!c.click&&
      this.mode==='ground'&&!this.asleep&&resting&&(this.script?.priority??0)<PRIORITY.nightSleep;
    const cur=c.cursor;
    if(!safe||!cur||cur.speed>650){
      this.handUntil=-Infinity;this.handStarted=null;return;
    }
    if(c.hovered){
      if(this.handStarted===null)this.handStarted=this.time;
      this.handUntil=Math.min(this.handStarted+4,this.time+.35);
    }else if(this.time>this.handUntil){
      this.handStarted=null;
    }
    c.gentleHand=this.time<this.handUntil;
  }

  interrupts(c) {
    const pri = this.script ? this.script.priority : -1;

    if (c.grab && this.mode !== 'held') return this.start('dragged', dragged(this), PRIORITY.dragged);
    if (this.mode === 'held') return;
    // A jump is airborne too, but it is not a fall: let its script finish.
    if (this.mode === 'air' && !this.airborne && pri < PRIORITY.fall) {
      return this.start('fall', fall(this), PRIORITY.fall);
    }
    if (this.mode !== 'ground') return;

    if (c.poke && pri < PRIORITY.poked) {
      const wasAsleep = this.asleep;
      this.brain.contact(wasAsleep ? 'wake' : 'pat');
      return this.start('poked', poked(this, wasAsleep), PRIORITY.poked);
    }

    // A hand resting on her is not a threat: she goes on with what she was
    // doing, but does not bolt from the cursor that is about to grab her.
    const p = this.persona, cur = c.cursor;
    if (!c.hovered && !c.gentleHand && !c.handPressed && pri < PRIORITY.scared && this.time > this.scareUntil) {
      const radius = this.body.w * 1.1 + 150 * p.shyness;
      const limit = 2200 * (1.35 - 0.8 * p.shyness) * (1 + this.habituation) * (this.asleep ? 1.8 : 1)
        * (1 + 0.35 * (this.brain.trust - 0.5)) * (1 - 0.12 * this.brain.stress);
      const rush = cur && cur.dist < radius && cur.speed > limit;
      const click = c.click && Math.hypot(c.click.x - this.x, c.click.y - (this.y - this.body.h / 2)) < radius * 0.8
        && this.rng.chance(0.4 + 0.5 * p.shyness);
      if (rush || click) {
        this.brain.startled();
        this.habituation += 0.4;
        this.scareUntil = this.time + 2.5;
        const wasAsleep = this.asleep;
        return this.start('scared', scared(this, rush ? cur : c.click, wasAsleep), PRIORITY.scared);
      }
    }

    // Long system idle at night: sleep until the user is back (an ordinary
    // nap already in progress turns into this).
    if (c.night && c.idleSec > 600 && !c.handPressed && pri < PRIORITY.nightSleep && this.time - this.wokeAt > 60) {
      const alreadyAsleep = this.asleep;
      this.start('nightSleep', nap(this, 0, { untilUserBack: true, alreadyAsleep }), PRIORITY.nightSleep);
      return;
    }
    if (c.stroke && !this.asleep && pri < PRIORITY.stroked && !c.pointerDown && !c.grab) {
      this.brain.contact('pat');
      return this.start('stroked', stroked(this), PRIORITY.stroked);
    }
    // A greeting is an invitation, not an obligation. Never interrupt sleep,
    // a committed ordinary action, or any physical/emotional interrupt.
    if (this.presence.ready(this.time) && !c.gentleHand && !this.asleep && !c.pointerDown &&
        c.idleSec < 3 && !c.typing && c.cursor && c.cursor.dist < 900 &&
        c.cursor.speed < 400 && this.brain.stress < 0.35 &&
        this.needs.energy > 0.3 && (pri < 0 || (pri === 0 && this.script?.action?.interruptible))) {
      this.presence.consume(this.time);
      return this.start('greet', greet(this), PRIORITY.greet);
    }
  }

  start(name, gen, priority, action = null, score = 0) {
    const previous=!this.script&&priority===0&&action&&!this.ctx?.quiet?this.continuity.take(this.time):null;
    this.continuity.clear();
    this.endScript();
    this.asleep = false;
    this.airborne = false; // whatever interrupted the jump now owns the flight
    if (this.mode === 'climb' && name !== 'dragged') this.startFalling();
    this.script = { name, gen, priority, action, score, habitBefore: this.habits.measure(name,this),
      previous, sequenceBefore:this.continuity.measure(name,this) };
    this.activityStats.add('action',name,'starts');
    this.intentPhase = null;
    this.dailyCue = null;
    this.rare.active = null;
    this.micro.active = null;
    this.mealRate = null;
  }

  endScript(completed=false) {
    const s = this.script;
    if (!s) return;
    this.activityStats.add('action',s.name,completed?'completed':'cancelled');
    this.rare.cancel(this);
    this.micro.cancel(this);
    if (s.action) this.cooldowns[s.action.name] = this.time + s.action.cooldown;
    if(s.name==='butterflyTrip')this.encounters.clear();
    this.script = null;
    this.intentPhase = null;
    this.dailyCue = null;
    this.rare.active = null;
    this.micro.active = null;
    this.mealRate = null;
  }

  bestAction(c) {
    // Hunger must not lose indefinitely to exploration or curiosity.
    const eat=ACTIONS.find(a=>a.name==='eat');
    if(this.brain.hunger>=.55&&eat.can(this,c)&&
      (this.cooldowns.eat??0)<=this.time&&!c.pointerDown&&!c.hovered&&!c.gentleHand)
      return {action:eat,u:2};
    let best = null;
    const candidates=[];
    for (const a of ACTIONS) {
      if ((this.cooldowns[a.name] || 0) > this.time) {this.activityStats.add('action',a.name,'cooldown');continue;}
      if (a.can && !a.can(this, c)) {this.activityStats.add('action',a.name,'blocked');continue;}
      candidates.push(a.name);
      const repeats = this.recent.filter(n => n === a.name).length;
      const u = a.score(this, c) + this.brain.bias(a.name) + this.brain.moodBias(a.name) + this.habits.bias(a.name)
        + this.varietyBias(a.name,c)
        + (c.quiet||repeats>=2||this.brain.hunger>=.7||this.needs.energy<=.3
          ?0:this.continuity.bias(a.name,this.time)) + this.rng.gauss() * 0.08 - 0.12 * repeats;
      if (!best || u > best.u) best = { action: a, u };
    }
    for(const n of candidates)if(n!==best?.action.name)this.activityStats.add('action',n,'superseded');
    return best;
  }

  varietyBias(name,c){
    if(!['groom','play','eat'].includes(name)||name==='eat'&&this.brain.hunger<.3)return 0;
    if(c.quiet||c.pointerDown||c.hovered||c.gentleHand||
        (c.night&&c.idleSec>=600)||this.needs.energy<.38||this.brain.stress>.3||
        this.brain.hunger>=.7||!this.safeRest())return 0;
    return .28*Math.min(1,Math.max(0,this.time-(this.activityLast[name]??0))/240);
  }

  begin(c, choice) {
    if (!choice || this.mode !== 'ground') return; // every action starts from a shelf
    this.recent = [choice.action.name, ...this.recent].slice(0, 4);
    this.activityLast[choice.action.name]=this.time;
    this.start(choice.action.name, choice.action.run(this, c), 0, choice.action, choice.u);
  }

  think(c) {
    // Let physics finish an airborne leg, but never continue social
    // intentions on a support while fullscreen/quiet suppresses input.
    if(c.quiet&&this.mode==='ground'&&['greet','pester','approachCursor','watchCursor','companionship'].includes(this.script?.name))
      this.endScript();
    // Let an accepted mouse-down finish becoming a drag or pat without
    // moving the body out of the hand. Physical interrupts still win.
    if(c.handPressed&&!c.grab&&this.mode==='ground')return;
    if(c.gentleHand&&this.mode==='ground'&&(this.script?.priority??0)<PRIORITY.nightSleep){
      // Stop an ordinary walk without freezing a walking sprite in mid-step.
      // Do not complete or reward an interrupted autonomous action.
      if(this.state==='walk'){this.endScript();this.setState('idle');}
      return;
    }
    // A selected short calm activity must get enough time to finish, not
    // be silently cut off by an ordinary score reconsideration.
    if(this.rare.active&&!this.asleep&&(this.script?.priority??0)===0&&
        this.rare.eligible(this).includes(this.rare.active.name))return;
    if(this.micro.active&&this.micro.eligible(this).includes(this.micro.active.name))return;
    // Nothing to stand on and nothing running: she is stuck (a script died
    // mid-air, say). Drop her; the fall interrupt takes it from there.
    if (this.mode !== 'ground' && !this.script) {
      if (this.mode !== 'held') this.startFalling();
      return;
    }
    const cur = this.script;
    // Restful actions give way when something clearly more attractive comes
    // up (the cursor arrived, say). Only while she is standing: every action
    // starts from a shelf, and swapping one in mid-air leaves it without one.
    if (this.mode === 'ground' && cur && cur.action && cur.action.interruptible && this.time >= this.nextReconsider) {
      this.nextReconsider = this.time + 1;
      const best = this.bestAction(c);
      if (best && best.action !== cur.action && best.u > cur.score + 0.3) this.begin(c, best);
    }
    for (let i = 0; i < 3; i++) {
      if (!this.script) {
        if (this.mode !== 'ground') return;
        this.begin(c, this.bestAction(c));
        if (!this.script) return;
      }
      const result=this.script.gen.next();
      if (!result.done) return;
      if(this.script.action&&result.value!==false)this.habits.complete(this.script.name,this.script.habitBefore,this);
      const {name,action,previous,sequenceBefore}=this.script;
      const after=this.continuity.measure(name,this);
      this.endScript(result.value!==false);
      if(action&&result.value!==false&&!c.quiet)
        this.continuity.finish(name,previous,after===null||sequenceBefore===null?null:(after-sequenceBefore)/.12,this.time);
    }
  }

  physics(world, dt) {
    if (this.mode !== 'air') return;
    const y0 = this.y;
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL_SPEED);
    // A throw loses its horizontal push; a jump she aimed herself does not,
    // or she would always land short of the shelf.
    if (!this.airborne) this.vx *= Math.max(0, 1 - 1.2 * dt);
    const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt;
    if (this.vy > 0) {
      const s = world.landing(nx, y0, ny);
      if (s) return this.land(s, nx);
    }
    const p = world.inBounds(nx, ny) ? { x: nx, y: ny } : world.clamp(nx, ny);
    if (p.x !== nx) this.vx *= -0.3;              // bounced off a screen edge
    if (p.y < ny - 0.5 && this.vy > 0) {          // hit the bottom of a screen
      return this.land(this.nearestFloor(world, p.x, p.y), p.x);
    }
    if (p.y > ny + 0.5) this.vy = 0;              // hit the top
    this.x = p.x; this.y = p.y;
  }

  land(shelf, x) {
    if (!shelf) return;
    this.lastFall = shelf.y - this.fallFrom;
    this.x = Math.min(Math.max(x, shelf.x1), shelf.x2);
    this.y = shelf.y;
    this.standOn(shelf);
  }

  nearestFloor(world, x, y) {
    let best = null, bestD = Infinity;
    for (const s of world.floors()) {
      const cx = Math.min(Math.max(x, s.x1), s.x2);
      const d = Math.hypot(cx - x, s.y - y);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best;
  }

  // Last line of defence: whatever happened (screens rearranged, overlay
  // resized), the body goes back inside the screens.
  keepInBounds(world) {
    if (!world.areas.length || world.inBounds(this.x, this.y)) return;
    const p = world.clamp(this.x, this.y);
    this.x = p.x; this.y = p.y;
    if (this.mode === 'ground' && !world.findSupport(this.support.src, this.x)) this.startFalling();
  }

  // Turn towards a nearby moving cursor, otherwise glance around now and then.
  attend(faceCursor) {
    if(this.ctx?.gentleHand||this.ctx?.hovered||this.script?.name==='stroked')return;
    if(this.rare.active?.name==='butterfly'||this.rare.active?.name==='bath')return;
    this.lookTimer -= this.dt;
    if (this.lookTimer > 0) return;
    const c = this.ctx.cursor;
    if (c && ((c.dist < 700 && c.speed > 30) || (faceCursor && c.dist < 1500))) {
      const dir = Math.sign(c.x - this.x);
      if (dir) this.facing = dir;
      this.lookTimer = this.rng.range(0.3, 0.9);
    } else {
      if (this.rng.chance(0.35)) this.facing = -this.facing;
      this.lookTimer = this.rng.range(3, 9);
    }
  }

  // Velocity that drops her onto the target, or null if it is out of reach.
  // The arc always clears the landing point by about a body height.
  launchFor(target) {
    const rise = Math.max(0, this.y - target.y);
    const apex = Math.max(rise + 0.9 * this.body.h, 0.35 * Math.abs(target.x - this.x));
    const vy = -Math.sqrt(2 * GRAVITY * apex);
    const disc = vy * vy + 2 * GRAVITY * (target.y - this.y);
    if (disc < 0) return null;
    const t = (-vy + Math.sqrt(disc)) / GRAVITY; // the descending crossing
    const vx = (target.x - this.x) / t;
    if (!(t > 0.05) || Math.abs(vx) > JUMP_VX) return null;
    return { vx, vy, t };
  }

  jumpTargets() {
    if (this.mode !== 'ground') return [];
    this.cache ??= {};
    this.cache.jump ??= this.ctx.world.jumpTargets(this.support, this.x, JUMP_RISE, JUMP_RUN)
      .filter(t => this.launchFor(t));
    return this.cache.jump;
  }

  pickJump() {
    const opts = this.jumpTargets();
    const weights = opts.map(t =>
      (t.shelf.kind === 'icon' ? 1.5 + this.persona.curiosity : 1)
      * (this.visited.includes(t.shelf.src) ? 0.3 : 1)
      * (t.rise > 0 ? 1.3 : 0.8)               // going up is more fun than down
      / (1 + t.dist / 400));
    let r = this.rng.next() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < opts.length; i++) if ((r -= weights[i]) <= 0) return opts[i];
    return opts[opts.length - 1];
  }

  climbOptions() {
    if (this.mode !== 'ground') return [];
    this.cache ??= {};
    this.cache.climb ??= this.ctx.world.climbTargets(this.support, this.x, MAX_CLIMB)
      .filter(t => t.shelf.x2 - t.shelf.x1 >= 30);
    return this.cache.climb;
  }

  pickClimb() {
    const opts = this.climbOptions();
    const weights = opts.map(t =>
      (t.shelf.kind === 'icon' ? 1.5 + this.persona.curiosity : 1)
      * (this.visited.includes(t.shelf.src) ? 0.3 : 1)
      * (1 + 2 * this.persona.curiosity * this.novelty.interest(t.shelf.src, this.time))
      / (1 + t.dist / 600) / (1 + t.rise / 500));
    let r = this.rng.next() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < opts.length; i++) if ((r -= weights[i]) <= 0) return opts[i];
    return opts[opts.length - 1];
  }

  safeRest() { return this.terrain.safeRest(this.support, this.body, this.time); }

  expedition() {
    if (this.needs.energy < 0.6 || this.brain.stress > 0.3 || this.persona.curiosity < 0.55) return null;
    const direct = new Set(this.climbOptions().map(t => t.shelf.src));
    const goals = new Set(this.ctx.world.shelves.filter(s => s.kind === 'window' &&
      !direct.has(s.src) && this.novelty.interest(s.src, this.time) > 0.25).map(s => s.src));
    const route = planClimbRoute(this.ctx.world, this.support, this.x, goals);
    return route?.length >= 2 ? route.at(-1).shelf.src : null;
  }

  // Points just past either end of the shelf where the body still fits.
  dropOptions() {
    const s = this.support;
    return [s.x1 - 6, s.x2 + 6].filter(x => this.ctx.world.inBounds(x, s.y));
  }
}
