// Explicit reachability inventory for the stock release pack.
// A compatibility entry is not a request for a separate autonomous action.
export const coverageGroups=[
  {kind:'group',names:['idle','land'],route:'base state variant groups'},
  {kind:'compatibility',names:['idle_calm','idle_blink','idle_settle','idle_zen','land_soft','land_splat',
    'eat','daily_eat_small','daily_eat_last','rare_mandarin'],route:'aliases / legacy fallback'},
  {kind:'fallback',names:['walk','wake','jump','scared'],route:'base state when optional hint is absent'},
  {kind:'state',names:['run','sit','sleep','groom','play','climb','fall','dragged'],route:'direct physical state'},
  {kind:'chain',names:['dragged_hold'],route:'dragged.next'},
  {kind:'variant',names:['rest_breathe','rest_blink','rest_ears'],route:'idle weighted variant'},
  {kind:'transition',names:['rest_sit_down','rest_stand_up','rest_lie_idle','rest_lie_sit','rest_wake'],
    route:'manifest transition with compatible source'},
  {kind:'motion',names:['walk_motion','motion_crouch','motion_rise','motion_apex','motion_descent',
    'motion_land','motion_land_heavy','play_roll','rest_relax'],route:'motionHint / state phase'},
  {kind:'expression',names:['wake_motion','scared_motion','affection','alert','drowsy','motion_stretch',
    'daily_yawn','daily_sniff','daily_satisfied','daily_wary','daily_delight'],route:'expression / CueClock'},
  {kind:'rare',names:['rare_sneeze','rare_scratch','rare_hiccup','rare_dream'],route:'RareEvents or MicroEvents'},
  {kind:'prop',names:['living_chew','living_mandarin','living_bath','living_butterfly'],route:'livingHint / propHint'},
  {kind:'turn',names:['turn_sit','turn_stand'],route:'TurnClock'},
];
export function animationCoverage(set){
  const rows=coverageGroups.flatMap(({kind,names,route})=>names.map(name=>({name,kind,route})));
  const actual=Object.keys(set.animations).sort(),expected=rows.map(r=>r.name).sort();
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error('stock animation coverage matrix differs from manifest');
  return rows;
}
