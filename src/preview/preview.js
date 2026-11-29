// Preview window: every loaded animation playing in a loop, with its name,
// frame count and fps, next to the list of manifest problems.

import { Animator, previewPeriod } from '../render/animator.js';
import { SpriteBank } from '../render/sprites.js';
import {drawProp,previewProp} from '../render/props.js';
import {previewEmotions} from '../render/emotions.js';

const bank = new SpriteBank();
const cards = [];
let set = null;
let frameRequest = null;
let reportedReady = false;

window.kapi.onSprites(async payload => {
  if (!await bank.apply(payload.set, payload.baseUrl, payload.version)) return;
  set = payload.set;
  build();
});

function build() {
  if (frameRequest !== null) cancelAnimationFrame(frameRequest);
  frameRequest = null;
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  cards.length = 0;

  const names = Object.keys(set.animations).sort((a, b) => {
    const ga = !!set.animations[a].variants, gb = !!set.animations[b].variants;
    return ga === gb ? a.localeCompare(b) : ga ? -1 : 1;
  });
  document.getElementById('count').textContent = names.length
    ? `— ${names.length}, масштаб ${set.scale}x`
    : '';

  if (!names.length) {
    grid.innerHTML = '<div class="empty">Ни одной анимации не загружено. Положите PNG и manifest.json в папку спрайтов — окно обновится само.</div>';
  }

  for (const name of names) {
    const a = set.animations[name];
    const card = document.createElement('div');
    card.className = 'card' + (a.variants ? ' group' : '');
    const stage = document.createElement('div');
    stage.className = 'stage';
    const canvas = document.createElement('canvas');
    const scale = a.variants ? previewScale(biggestVariant(a)) : previewScale(a);
    canvas.width = 190;
    canvas.height = 120;
    stage.append(canvas);

    const meta = document.createElement('div');
    meta.className = 'meta';
    const tag = value => {
      const el = document.createElement('span');
      el.className = 'tag';
      el.textContent = value;
      meta.append(el);
    };
    if (a.variants) {
      tag('группа');
      meta.append(' варианты: ' + a.variants.map(v => `${v.name}${v.weight !== 1 ? ` ×${v.weight}` : ''}`).join(', '));
    } else {
      tag(`${a.frames} кадр.`);
      tag(`${a.fps} fps`);
      tag(a.loop ? 'цикл' : a.next ? '→ ' + a.next : 'до конца');
      meta.append(document.createElement('br'), `${a.file} — ${a.frameW}×${a.frameH}`);
    }
    const title = document.createElement('div');
    title.className = 'name';
    title.textContent = name;
    card.append(stage, title, meta);
    grid.append(card);

    const animator = new Animator();
    animator.apply(set);
    animator.update(name, 0, 0);
    cards.push({ ctx: canvas.getContext('2d'), animator, name, scale, canvas,
      elapsed: 0, serial: 0, period: name==='living_butterfly'?4.6:previewPeriod(a) });
  }

  showProblems();
  last = performance.now();
  if (cards.length) frameRequest = requestAnimationFrame(tick);
}

function biggestVariant(group) {
  return group.variants.map(v => set.animations[v.name]).filter(Boolean)
    .sort((a, b) => b.frameW * b.frameH - a.frameW * a.frameH)[0];
}

function previewScale(a) {
  if (!a) return 1;
  return Math.max(1, Math.min(set.scale, Math.floor(170 / a.frameW), Math.floor(110 / a.frameH)));
}

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const card of cards) {
    card.elapsed += dt;
    if (card.elapsed >= card.period) {
      card.elapsed = 0;
      card.serial++;
    }
    const view = card.animator.update(card.name, card.serial, dt);
    const ctx = card.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, card.canvas.width, card.canvas.height);
    const img = bank.image(view.anim);
    if (!img) {
      ctx.fillStyle = '#ff00aa';
      ctx.font = '12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`нет кадров: ${view.missing}`, card.canvas.width / 2, card.canvas.height / 2);
      continue;
    }
    const a = view.anim;
    const w = a.frameW * card.scale, h = a.frameH * card.scale;
    ctx.drawImage(img, view.frame * a.frameW, 0, a.frameW, a.frameH,
      Math.round((card.canvas.width - w) / 2), card.canvas.height - h, w, h);
    drawProp(ctx,previewProp(view,card.elapsed),card.canvas.width/2,card.canvas.height,1,card.scale);
    for(const effect of previewEmotions(view,bank.box(a,view.frame),card.elapsed,set.emotionEffects))
      drawProp(ctx,effect,card.canvas.width/2,card.canvas.height,1,card.scale);
  }
  if (!reportedReady && cards.length) {
    reportedReady = true;
    window.kapi.ready();
  }
  frameRequest = requestAnimationFrame(tick);
}

function showProblems() {
  const box = document.getElementById('problems');
  box.innerHTML = '';
  if (!set.problems.length) {
    box.innerHTML = '<div class="ok">Ошибок нет.</div>';
    return;
  }
  const order = { error: 0, warn: 1 };
  for (const p of [...set.problems].sort((a, b) => order[a.level] - order[b.level])) {
    const el = document.createElement('div');
    el.className = `problem ${p.level}`;
    if (p.anim) {
      const name = document.createElement('b');
      name.textContent = p.anim;
      el.append(name);
    }
    el.append(p.msg);
    box.append(el);
  }
}
