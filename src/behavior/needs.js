// Needs: slow numbers 0..1 drifting with time and with what the pet does.
//   energy    - drains with activity, refills in sleep
//   boredom   - grows at rest, falls with anything lively
//   curiosity - grows by itself, satisfied by exploring and the cursor
//   social    - grows while the cursor stays away, falls when it is around

const EFFORT = { walk: 1, run: 3.5, climb: 3, play: 2.5, scared: 3, dragged: 1.5 };
const LIVELY = { run: -0.012, play: -0.012, climb: -0.01, eat: -0.004, walk: -0.002, groom: -0.002 };

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

export function initialNeeds(rng) {
  return {
    energy: rng.range(0.6, 0.9),
    boredom: rng.range(0.1, 0.4),
    curiosity: rng.range(0.3, 0.6),
    social: rng.range(0.2, 0.5),
  };
}

export function updateNeeds(n, { state, asleep, persona: p, alert, cursorNear, sinceCursorNear, exploring }, dt) {
  if (asleep) {
    n.energy += dt * 0.005 * (0.5 + (1 - alert));
    n.boredom -= dt * 0.002;
  } else {
    n.energy -= dt * (0.0004 * (0.6 + p.laziness) + (EFFORT[state] || 0) * 0.0007);
    n.boredom += dt * (LIVELY[state] ?? 0.0035 * (1.2 - 0.6 * p.laziness));
  }

  n.curiosity += dt * (exploring ? -0.02 : 0.0018 * (0.5 + p.curiosity));
  if (cursorNear) n.curiosity -= dt * 0.004;

  if (cursorNear) n.social -= dt * 0.01;
  else if (sinceCursorNear > 45) n.social += dt * 0.0012;

  for (const k in n) n[k] = clamp01(n[k]);
}
