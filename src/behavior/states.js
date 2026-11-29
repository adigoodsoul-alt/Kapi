// Every state the behaviour can put the pet in. The renderer needs an
// animation for each; the sprite loader warns about the missing ones.
export const STATES = [
  'idle', 'walk', 'run', 'sit', 'sleep', 'wake', 'jump', 'climb', 'fall', 'land',
  'play', 'eat', 'groom', 'scared', 'dragged',
];

// States in which the pet does not move: the render loop can slow down.
export const STILL_STATES = new Set(['idle', 'sit', 'sleep', 'eat', 'groom', 'wake', 'land']);
