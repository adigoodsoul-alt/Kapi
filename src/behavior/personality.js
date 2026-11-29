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
