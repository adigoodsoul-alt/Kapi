// The polished manifest retains older tracks for compatibility. Do not
// advertise them as newly approved art. Unknown/custom sets remain intact.
const legacy=new Set(['idle_calm','idle_blink','idle_settle','idle_zen',
  'land','land_soft','land_splat','eat','daily_eat_small','daily_eat_last',
  'rare_scratch','rare_dream','rare_mandarin']);
export function previewCatalog(set){
  const names=Object.keys(set.animations);
  if(!set.alignedProps)return {current:names,reserve:[]};
  return {current:names.filter(n=>!legacy.has(n)),reserve:names.filter(n=>legacy.has(n))};
}
