// Personality: a few constants rolled once on first launch and kept forever,
// so two installs never behave alike.
export function rollPersonality(random = Math.random) {
  const trait = () => Math.round((0.15 + 0.7 * random()) * 100) / 100;
  return {
    shyness: trait(),     // how easily the cursor scares her
    laziness: trait(),    // longer rests, slower walk, less running
    curiosity: trait(),   // climbing, exploring, interest in the cursor
    playfulness: trait(), // play and zoomies
    seed: Math.floor(random() * 2 ** 32),
  };
}

// Keep valid traits when repairing an old or partially written profile.
export function repairPersonality(value, random = Math.random) {
  const keys = ['shyness', 'laziness', 'curiosity', 'playfulness'];
  const validTrait = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  const validSeed = v => Number.isInteger(v) && v >= 0 && v <= 0xffffffff;
  if (value && keys.every(k => validTrait(value[k])) && validSeed(value.seed)) {
    return { personality: value, repaired: false };
  }
  const personality = rollPersonality(random);
  for (const k of keys) if (validTrait(value?.[k])) personality[k] = value[k];
  if (validSeed(value?.seed)) personality.seed = value.seed;
  return { personality, repaired: true };
}
