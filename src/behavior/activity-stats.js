// Fixed vocabulary and aggregate counters only. No inputs or event history.
export const activityNames=['idle','sit','wander','explore','walk','jump','descend','nap','eat','groom','play','zoomies',
  'returnToRest','watchCursor','approachCursor','pester','companionship','butterflyTrip','greet','nightSleep',
  'dragged','fall','scared','poked','stroked'];
export const eventNames=['sneeze','scratch','hiccup','dream','mandarin','butterfly','bath','sniff','yawn','stretch','scheduler'];
export const reasonNames=['blocked','cooldown','occupied','superseded','unsafe','contact','quiet'];
export const activityKeys=[...activityNames.map(n=>'action_'+n),...['rare','micro'].flatMap(k=>eventNames.map(n=>k+'_'+n))];
export const outcomeNames=['starts','completed','cancelled',...reasonNames];
export function blockedReason(p){
  if(p.ctx?.quiet)return 'quiet';
  if(p.ctx?.grab||p.ctx?.pointerDown||p.ctx?.hovered||p.ctx?.gentleHand)return 'contact';
  if(p.mode!=='ground'||!p.safeRest())return 'unsafe';
  return 'blocked';
}
export class ActivityStats{
  constructor(){this.rows=Object.create(null);}
  add(kind,name,outcome){
    const names=kind==='action'?activityNames:['rare','micro'].includes(kind)?eventNames:null;
    if(!names?.includes(name)||!outcomeNames.includes(outcome))return;
    const row=this.rows[kind+'_'+name]??=Object.create(null);
    row[outcome]=(row[outcome]??0)+1;
  }
  drain(){const rows=this.rows;this.rows=Object.create(null);return rows;}
}
