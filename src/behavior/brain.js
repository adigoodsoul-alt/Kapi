// A small affect and learning model. All clocks are simulation time.
// The durable part contains no window handles, coordinates or input history.
import {normalizeHabits} from './habits.js';
const clamp = (v, min = 0, max = 1) => Math.max(min, Math.min(max, v));
const number = (v, fallback, max = 1) => typeof v === 'number' && Number.isFinite(v)
  ? clamp(v, 0, max) : fallback;
const ZONES = ['left', 'middle', 'right'];
export const MEMORY_VERSION = 2;

export function normalizeMemory(raw) {
  const data = raw?.version === MEMORY_VERSION || raw?.version === 1 ? raw : null;
  return {
    version: MEMORY_VERSION,
    trust: number(data?.trust, 0.5),
    rest: ZONES.map((_, i) => number(data?.rest?.[i], 0, 3600)),
    habits: normalizeHabits(data?.version===MEMORY_VERSION?data.habits:null),
  };
}

export class Brain {
  constructor(memory) {
    this.memory = normalizeMemory(memory);
    this.stress = 0;
    this.joy = 0.5;
    this.hunger = 0.25;
    this.clock = 0;
    this.lastContact = -Infinity;
    this.restTimer = 0;
    this.restZone = null;
    this.restCredit = 0;
    this.attentionDebt = 0;
    this.mood = 'neutral';
    this.moodJoy = 0.5;
    this.moodStress = 0;
  }

  get trust() { return this.memory.trust; }
  snapshot() { return normalizeMemory(this.memory); }

  // Slow affect with hysteresis: an isolated gesture does not switch the
  // entire activity pattern. Acute safety still uses the immediate stress.
  updateMood(dt) {
    const alpha = Math.min(1, dt / 12);
    this.moodJoy += (this.joy - this.moodJoy) * alpha;
    this.moodStress += (this.stress - this.moodStress) * alpha;
    if (this.moodStress > 0.18 || (this.mood === 'cautious' && this.moodStress > 0.08))
      this.mood = 'cautious';
    else if (this.moodJoy > 0.68 || (this.mood === 'cheerful' && this.moodJoy > 0.57))
      this.mood = 'cheerful';
    else this.mood = 'neutral';
  }

  moodBias(name) {
    if (this.mood === 'cautious') {
      if (['sit','groom','idle'].includes(name)) return 0.10;
      if (['zoomies','jump','explore','play','approachCursor','companionship'].includes(name)) return -0.10;
    }
    if (this.mood === 'cheerful') {
      if (['play','zoomies','wander'].includes(name)) return 0.07;
    }
    return 0;
  }

  // Only intentional contact can build lasting trust. Ordinary desktop
  // activity is not a punishment, nor is absence.
  contact(kind) {
    if (kind === 'rough') {
      this.stress = clamp(this.stress + 0.35);
      this.joy = clamp(this.joy - 0.12);
      this.memory.trust = clamp(this.trust - 0.04);
      this.lastContact = this.clock;
      return;
    }
    if (this.clock - this.lastContact < 8) return;
    this.lastContact = this.clock;
    if (kind === 'wake') return;
    // Familiarity develops quickly at first, then more slowly. No finite
    // streak of ordinary pats should act as a shortcut to maximum trust.
    const gain = (kind === 'gentle' ? 0.015 : 0.025) * 2 * (1 - this.trust);
    this.memory.trust = clamp(this.trust + gain);
    this.stress = clamp(this.stress - 0.12);
    this.joy = clamp(this.joy + 0.15);
  }

  startled() {
    this.stress = clamp(this.stress + 0.32);
    this.moodStress = clamp(this.moodStress + 0.08);
    this.joy = clamp(this.joy - 0.06);
  }

  // Relative zones, deliberately shared between floors: no monitor identity
  // or precise screen geometry survives a restart.
  zone(shelf, x) {
    if (shelf?.kind !== 'floor' || shelf.x2 - shelf.x1 < 150) return null;
    return Math.min(2, Math.floor(clamp((x - shelf.x1) / (shelf.x2 - shelf.x1)) * 3));
  }

  favorite(shelf) {
    if (this.zone(shelf, shelf?.x1) === null) return null;
    const rest = this.memory.rest;
    const index = rest.indexOf(Math.max(...rest));
    const total = rest.reduce((a, b) => a + b, 0);
    if (rest[index] < 30 || rest[index] / total < 0.45) return null;
    return shelf.x1 + (shelf.x2 - shelf.x1) * (index + 0.5) / 3;
  }

  tick(pet, dt) {
    this.clock += dt;
    const resting = pet.state === 'sit' || pet.state === 'sleep' || pet.state === 'idle';
    this.stress = Math.max(0, this.stress - dt * (pet.state === 'groom' ? 0.04 : resting ? 0.023 : 0.012));
    this.joy += (0.5 - this.joy) * Math.min(1, dt / 80);
    if (pet.state === 'play') this.joy = clamp(this.joy + dt * 0.018);
    if (pet.state === 'eat') {
      this.hunger = clamp(this.hunger - dt * (pet.mealRate??0.095));
      this.joy = clamp(this.joy + dt * 0.012);
    } else {
      this.hunger = clamp(this.hunger + dt * (pet.asleep
        ? (pet.script?.name==='nightSleep' ? 0.00006 : 0.00012) : 0.00045));
    }
    // Attention has a budget, not an endless demand. Ordinary contact and
    // autonomous play still work when the user is busy.
    this.attentionDebt = clamp(this.attentionDebt + dt * (pet.script?.name === 'pester' ? 0.035 : -0.009));
    this.updateMood(dt);
    // Only independent rest is evidence; a return chosen from memory is
    // not new evidence for that memory. Long sleep must not dominate it.
    const zone = resting && !pet.asleep && !['nightSleep','returnToRest','butterflyTrip'].includes(pet.script?.name) &&
      this.stress < 0.25 && pet.mode === 'ground'
      ? this.zone(pet.support, pet.x) : null;
    if (zone !== this.restZone) { this.restZone = zone; this.restTimer = 0; this.restCredit = 0; }
    if (zone !== null && this.restCredit < 60) {
      this.restTimer += dt;
      if (this.restTimer >= 5) {
        this.restTimer -= 5;
        // Slow forgetting avoids permanent lock-in to the first good corner.
        this.restCredit += 5;
        for (let i = 0; i < 3; i++) this.memory.rest[i] *= 0.99;
        this.memory.rest[zone] = Math.min(3600, this.memory.rest[zone] + 5);
      }
    }
  }

  // A bounded modifier, never a replacement for needs or physics.
  bias(name) {
    const trust = this.trust - 0.5, joy = this.joy - 0.5;
    switch (name) {
      case 'eat': return 0.55 * Math.max(0, this.hunger - 0.25);
      case 'sit': return 0.20 * this.stress;
      case 'groom': return 0.23 * this.stress;
      case 'idle': return 0.13 * this.stress;
      case 'nap': return 0.08 * this.stress;
      case 'play': return 0.12 * joy - 0.30 * this.stress;
      case 'zoomies': return 0.10 * joy - 0.25 * this.stress;
      case 'explore': case 'jump': return -0.20 * this.stress;
      case 'watchCursor': return 0.18 * trust - 0.08 * this.stress;
      case 'approachCursor': return 0.32 * trust - 0.45 * this.stress;
      case 'pester': return 0.10 * trust - 0.25 * this.stress - 0.65 * this.attentionDebt;
      default: return 0;
    }
  }
}
