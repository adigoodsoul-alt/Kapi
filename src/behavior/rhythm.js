// Daily rhythm. Capybaras are crepuscular: most active at dawn and dusk,
// dozing through the middle of the day, asleep at night.
// Alertness 0..1 by local hour, linear between the points.
const CURVE = [
  [0, 0.08], [4, 0.08], [5, 0.45], [6, 0.95], [8, 0.9], [10, 0.6],
  [12, 0.42], [14, 0.42], [16, 0.65], [18, 1], [20, 0.9], [22, 0.4],
  [23, 0.2], [24, 0.08],
];

export function alertness(hour) {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < CURVE.length; i++) {
    const [h1, v1] = CURVE[i];
    if (h <= h1) {
      const [h0, v0] = CURVE[i - 1];
      return v0 + ((v1 - v0) * (h - h0)) / (h1 - h0);
    }
  }
  return CURVE[0][1];
}

export const isNight = hour => alertness(hour) < 0.3;
