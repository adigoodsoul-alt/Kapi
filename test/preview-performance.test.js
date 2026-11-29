import test from 'node:test';
import assert from 'node:assert/strict';
import {PreviewPaintCache} from '../src/preview/paint-cache.js';
import {Animator} from '../src/render/animator.js';

const view=(frame=0,name='idle')=>({anim:{name},frame,missing:null});
test('preview never paints offscreen or unchanged pixels, including placeholders',()=>{
  const c=new PreviewPaintCache();
  assert.equal(c.needsPaint(false,view()),false);
  assert.equal(c.last,null);
  assert.equal(c.needsPaint(true,view()),true);
  assert.equal(c.needsPaint(true,view()),false);
  assert.equal(c.needsPaint(false,view(1)),false);
  assert.equal(c.needsPaint(true,view(1)),true);
  assert.equal(c.needsPaint(true,view(1,'sit')),true);
  assert.equal(c.needsPaint(true,{anim:null,missing:'sit',frame:0}),true);
  assert.equal(c.needsPaint(true,{anim:null,missing:'sit',frame:0}),false);
  assert.equal(c.needsPaint(true,{anim:null,missing:'walk',frame:0}),true);
});
test('prop changes, emotion movement and expiry repaint even when the body is unchanged',()=>{
  const c=new PreviewPaintCache(),v=view();
  assert.equal(c.needsPaint(true,v),true);
  assert.equal(c.needsPaint(true,v,{key:'melon:0'}),true);
  assert.equal(c.needsPaint(true,v,{key:'melon:0'}),false);
  assert.equal(c.needsPaint(true,v,{key:'melon:1'},[{key:'heart:0'}]),true);
  assert.equal(c.needsPaint(true,v,{key:'melon:1'},[{key:'heart:1'}]),true);
  assert.equal(c.needsPaint(true,v,{key:'melon:1'},[]),true);
  assert.equal(c.needsPaint(true,v),true);
  assert.equal(c.needsPaint(true,v),false);
});
test('offscreen cards retain animation phase and paint the current frame on return',()=>{
  const a=new Animator(()=>0),b=new Animator(()=>0);
  const set={animations:{walk:{name:'walk',frames:4,fps:6,loop:true}}};
  a.apply(set);b.apply(set);
  const cache=new PreviewPaintCache();
  let paints=0;
  for(let i=0;i<600;i++){
    const v=a.update('walk',0,1/60);
    const expected=b.update('walk',0,1/60);
    assert.deepEqual(v,expected);
    if(cache.needsPaint(i<60||i>=540,v))paints++;
  }
  assert.ok(paints>=10&&paints<=14,String(paints));
});
test('preview repaint workload scales with visible changed frames, not the monitor refresh rate',()=>{
  const cards=Array.from({length:60},()=>new PreviewPaintCache());
  let paints=0;
  for(let i=0;i<600;i++)for(let j=0;j<cards.length;j++)
    if(cards[j].needsPaint(j<12,view(Math.floor(i/10)%4)))paints++;
  assert.equal(paints,720);
  assert.equal(600*60/paints,50);
});
