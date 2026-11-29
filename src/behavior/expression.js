// A presentation cue derived from the current intention, never a new
// physical state. Safety states take precedence over emotional cues.
export function expression(pet) {
  const { state, script, intentPhase, asleep, needs } = pet;
  if (state === 'scared') return 'scared_motion';
  if (state === 'wake') return 'wake_motion';
  if (state === 'walk' && pet.mode === 'ground') return 'walk_motion';
  if (asleep || pet.mode !== 'ground') return null;
  if (state !== 'sit' && state !== 'idle') return null;
  if (script?.name === 'stroked' && intentPhase === 'enjoyContact') return 'affection';
  if (state === 'idle' && (intentPhase === 'noticeReturn' || intentPhase === 'routeSurvey')) return 'alert';
  if (state === 'idle' && intentPhase === 'survey') return 'alert';
  if (state === 'sit' && needs.energy < 0.38 &&
      (script?.name === 'nap' || script?.name === 'nightSleep' ||
       (script?.name === 'returnToRest' && intentPhase === 'settle'))) return 'drowsy';
  return null;
}
