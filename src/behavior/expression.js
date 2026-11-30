// A presentation cue derived from the current intention, never a new
// physical state. Safety states take precedence over emotional cues.
export function expression(pet) {
  const { state, script, intentPhase, asleep, needs } = pet;
  if (state === 'scared') return 'scared_motion';
  if (state === 'wake') return 'wake_motion';
  if (state === 'walk' && pet.mode === 'ground') return 'walk_motion';
  if(pet.mode==='ground'&&pet.rare?.cue)return pet.rare.cue;
  if (asleep || pet.mode !== 'ground') return null;
  if (state === 'eat') return pet.dailyCue === 'mealSmall' ? 'daily_eat_small'
    : pet.dailyCue === 'mealLast' ? 'daily_eat_last' : null;
  if (state !== 'sit' && state !== 'idle') return null;
  const cue = {yawn:'daily_yawn',stretch:'motion_stretch',sniff:'daily_sniff',
    satisfied:'daily_satisfied',wary:'daily_wary',delight:'daily_delight'}[pet.dailyCue];
  if (cue) return cue;
  if(pet.micro?.cue)return pet.micro.cue;
  if (script?.name === 'stroked' && intentPhase === 'enjoyContact') return 'affection';
  if (state === 'idle' && (intentPhase === 'noticeReturn' || intentPhase === 'routeSurvey')) return 'alert';
  if (state === 'idle' && ['survey','spotButterfly','watchButterfly','morningSurvey'].includes(intentPhase)) return 'alert';
  if (state === 'sit' && needs.energy < 0.38 &&
      (script?.name === 'nap' || script?.name === 'nightSleep' ||
       (script?.name === 'returnToRest' && intentPhase === 'settle'))) return 'drowsy';
  return null;
}
