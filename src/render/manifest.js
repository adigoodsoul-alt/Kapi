// Sprite manifest: reading, filling in what can be derived, and checking.
//
// Runs in the main process (needs the file system). The result is plain
// data sent to the overlay and preview windows. Nothing here throws on bad
// input: every problem becomes an entry in `problems`, and a broken
// animation is simply left out, so the renderer draws its placeholder.

import fs from 'node:fs';
import path from 'node:path';

const ANIM_KEYS = new Set(['frames', 'fps', 'loop', 'next', 'file', 'variants', 'stride']);
const TOP_KEYS = new Set(['scale', 'defaults', 'animations', 'transitions', 'emotionEffects', 'alignedProps','visualFinal1','visualFinal2','visualFinal3','visualFinal4']);
const DEFAULT_KEYS = new Set(['fps', 'loop']);
// Bound work before opening/decoding a user-supplied sprite sheet.
export const RESOURCE_LIMITS=Object.freeze({manifest:256*1024,animations:256,frames:128,
  scale:6,fps:60,dimension:8192,frame:512,pixels:2*1024*1024,totalPixels:16*1024*1024,
  fileBytes:8*1024*1024,weight:10000});
const safeName=n=>typeof n==='string'&&n.length>0&&n.length<=64&&
  !Object.hasOwn(Object.prototype,n)&&n!=='prototype'&&!/[\\/\x00-\x1f]/.test(n);
const safeFile=n=>typeof n==='string'&&n.length<=160&&/^[^\\/:*?"<>|\x00-\x1f]+\.png$/i.test(n)&&
  !/^[. ]|[. ]$/.test(n)&&!/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*\./i.test(n);
function localFile(dir,name){
  if(!safeFile(name))return null;
  const file=path.join(dir,name);
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>RESOURCE_LIMITS.fileBytes)return null;
    if(path.dirname(fs.realpathSync(file))!==fs.realpathSync(dir))return null;
    return file;
  }catch(e){return e.code==='ENOENT'?file:null;} // missing file gets its usual diagnostic
}

// Width and height from the PNG header, or null if it is not a PNG.
export function pngSize(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!buf || buf.length < 24 || sig.some((b, i) => buf[i] !== b) || buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function readPngSize(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(24);
      fs.readSync(fd, buf, 0, 24, 0);
      return pngSize(buf);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined; // missing or unreadable
  }
}

const isPosInt = v => Number.isInteger(v) && v > 0;
const isPosNum = v => typeof v === 'number' && Number.isFinite(v) && v > 0;

// dir: sprite folder. states: every state the behaviour may ask for.
export function loadSprites(dir, states = []) {
  const problems = [];
  const err = (anim, msg) => problems.push({ level: 'error', anim, msg });
  const warn = (anim, msg) => problems.push({ level: 'warn', anim, msg });
  const result = { dir, scale: 3, animations: {}, problems };

  const manifestPath = path.join(dir, 'manifest.json');
  let text;
  try {
    const info=fs.lstatSync(manifestPath);
    if(!info.isFile()||info.isSymbolicLink()||info.size>RESOURCE_LIMITS.manifest){
      err(null,'manifest.json превышает лимит или не является обычным файлом');
      return result;
    }
    text = fs.readFileSync(manifestPath, 'utf8');
  } catch {
    warn(null, `нет файла ${manifestPath} — все состояния рисуются заглушками`);
    for (const s of states) warn(s, 'нет анимации для этого состояния — будет заглушка');
    return result;
  }

  let json;
  try {
    json = JSON.parse(text.replace(/^﻿/, ''));
  } catch (e) {
    err(null, `manifest.json не разбирается как JSON: ${e.message}`);
    return result;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    err(null, 'manifest.json должен быть объектом { "scale", "defaults", "animations" }');
    return result;
  }

  for (const k of Object.keys(json)) if (!TOP_KEYS.has(k)) warn(null, `неизвестное поле верхнего уровня "${k}"`);
  if(json.emotionEffects===true)result.emotionEffects=true;
  else if(json.emotionEffects!==undefined&&json.emotionEffects!==false)warn(null,'emotionEffects должен быть true или false');
  if(json.alignedProps===true)result.alignedProps=true;
  else if(json.alignedProps!==undefined&&json.alignedProps!==false)warn(null,'alignedProps должен быть true или false');
  if(json.visualFinal1===true)result.visualFinal1=true;
  else if(json.visualFinal1!==undefined&&json.visualFinal1!==false)warn(null,'visualFinal1 должен быть true или false');
  if(json.visualFinal2===true)result.visualFinal2=true;
  else if(json.visualFinal2!==undefined&&json.visualFinal2!==false)warn(null,'visualFinal2 должен быть true или false');
  if(json.visualFinal3===true)result.visualFinal3=true;
  else if(json.visualFinal3!==undefined&&json.visualFinal3!==false)warn(null,'visualFinal3 должен быть true или false');
  if(json.visualFinal4===true)result.visualFinal4=true;
  else if(json.visualFinal4!==undefined&&json.visualFinal4!==false)warn(null,'visualFinal4 должен быть true или false');

  if (json.scale !== undefined) {
    if (isPosInt(json.scale)&&json.scale<=RESOURCE_LIMITS.scale) result.scale = json.scale;
    else err(null, `scale должен быть целым числом больше нуля, а не ${JSON.stringify(json.scale)} — беру 3`);
  }

  const defaults = { fps: 10, loop: true };
  const d = json.defaults ?? {};
  if (typeof d !== 'object' || Array.isArray(d)) err(null, 'defaults должен быть объектом');
  else {
    for (const k of Object.keys(d)) if (!DEFAULT_KEYS.has(k)) warn(null, `неизвестное поле defaults.${k}`);
    if (d.fps !== undefined) { if (isPosNum(d.fps)&&d.fps>=.1&&d.fps<=RESOURCE_LIMITS.fps) defaults.fps = d.fps; else err(null, 'defaults.fps вне диапазона 0.1–60'); }
    if (d.loop !== undefined) { if (typeof d.loop === 'boolean') defaults.loop = d.loop; else err(null, `defaults.loop должен быть true или false, а не ${JSON.stringify(d.loop)}`); }
  }

  const anims = json.animations ?? {};
  if (typeof anims !== 'object' || Array.isArray(anims)) {
    err(null, 'animations должен быть объектом { "имя": { ... } }');
    return result;
  }

  const used = new Set();
  const groups = {};
  const decoded=new Map();
  let totalPixels=0;
  if(Object.keys(anims).length>RESOURCE_LIMITS.animations){
    err(null,'слишком много анимаций (максимум 256)');return result;
  }

  for (const [name, spec] of Object.entries(anims)) {
    if(!safeName(name)){err(null,'недопустимое имя анимации');continue;}
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) { err(name, 'описание анимации должно быть объектом'); continue; }
    for (const k of Object.keys(spec)) if (!ANIM_KEYS.has(k)) warn(name, `неизвестное поле "${k}" (опечатка?)`);

    if (spec.variants !== undefined) {
      if (spec.frames !== undefined || spec.file !== undefined) err(name, 'группа с variants не может иметь frames/file — это разные виды анимации');
      let list = null;
      if (Array.isArray(spec.variants)) list = spec.variants.map(v => ({ name: v, weight: 1 }));
      else if (spec.variants && typeof spec.variants === 'object') list = Object.entries(spec.variants).map(([v, w]) => ({ name: v, weight: w }));
      if (!list || !list.length) { err(name, 'variants должен быть непустым списком ["a", "b"] или объектом {"a": вес}'); continue; }
      const bad = list.filter(v => !safeName(v.name) || !isPosNum(v.weight)||v.weight>RESOURCE_LIMITS.weight);
      if(list.length>RESOURCE_LIMITS.animations){err(name,'слишком много вариантов');continue;}
      if (bad.length) { err(name, 'в variants должны быть имена анимаций и веса больше нуля'); continue; }
      groups[name] = list;
      continue;
    }

    if (spec.frames === undefined) { err(name, 'не указано frames (число кадров)'); continue; }
    if (!isPosInt(spec.frames)||spec.frames>RESOURCE_LIMITS.frames) { err(name, 'frames должен быть целым числом 1–128'); continue; }

    const fps = spec.fps ?? defaults.fps;
    const loop = spec.loop ?? defaults.loop;
    let ok = true;
    if (!isPosNum(fps)||fps<.1||fps>RESOURCE_LIMITS.fps) { err(name, 'fps вне диапазона 0.1–60'); ok = false; }
    if (typeof loop !== 'boolean') { err(name, `loop должен быть true или false, а не ${JSON.stringify(spec.loop)}`); ok = false; }
    if (spec.file !== undefined && (typeof spec.file !== 'string' || !spec.file)) { err(name, 'file должен быть именем файла'); continue; }

    const file = spec.file ?? `${name}.png`;
    const candidate=localFile(dir,file);
    if(!candidate){err(name,'file должен быть локальным PNG в папке спрайтов, в пределах лимита');continue;}
    used.add(file.toLowerCase());
    const size = readPngSize(candidate);
    if (size === undefined) { err(name, `файл ${file} не найден`); continue; }
    if (size === null) { err(name, `${file} — не PNG`); continue; }
    if(!size.width||!size.height||size.width>RESOURCE_LIMITS.dimension||size.height>RESOURCE_LIMITS.frame||
       size.width*size.height>RESOURCE_LIMITS.pixels||size.width/spec.frames>RESOURCE_LIMITS.frame){
      err(name,'размер PNG превышает допустимый предел');continue;
    }
    if (size.width % spec.frames !== 0) {
      const near = [spec.frames - 1, spec.frames + 1].filter(n => n > 0 && size.width % n === 0);
      err(name, `ширина ${file} (${size.width}px) не делится на ${spec.frames} кадров` +
        (near.length ? ` — может быть, кадров ${near.join(' или ')}?` : ''));
      continue;
    }
    if (!ok) continue;
    const key=file+':'+spec.frames;
    if(!decoded.has(key)){
      const pixels=size.width*size.height;
      if(totalPixels+pixels>RESOURCE_LIMITS.totalPixels){err(name,'превышен общий бюджет пикселей');continue;}
      decoded.set(key,pixels);totalPixels+=pixels;
    }
    if(spec.next!=null&&!safeName(spec.next)){err(name,'недопустимое имя next');continue;}
    if (spec.next !== undefined && loop) warn(name, `next "${spec.next}" не сработает: анимация зациклена (loop: true)`);

    result.animations[name] = {
      name, file, frames: spec.frames, fps, loop, next: loop ? null : spec.next ?? null,
      frameW: size.width / spec.frames, frameH: size.height, width: size.width, height: size.height,
    };
    if (spec.stride !== undefined) {
      if (loop && isPosNum(spec.stride) && spec.stride >= 4 && spec.stride <= 256)
        result.animations[name].stride = spec.stride;
      else warn(name, 'stride должен быть длиной цикла 4–256 px для циклической анимации');
    }
  }

  // Groups: every variant must be a real, playable animation.
  for (const [name, list] of Object.entries(groups)) {
    const good = [];
    for (const v of list) {
      if (Object.hasOwn(groups,v.name)) err(name, `вариант "${v.name}" сам является группой — вложенные группы не поддерживаются`);
      else if (!Object.hasOwn(anims,v.name)) err(name, `неизвестный вариант "${v.name}"`);
      else if (!Object.hasOwn(result.animations,v.name)) warn(name, `вариант "${v.name}" пропущен из-за ошибки в нём`);
      else good.push(v);
    }
    if (good.length) result.animations[name] = { name, variants: good };
    else err(name, 'ни одного рабочего варианта — будет заглушка');
  }

  for (const a of Object.values(result.animations)) {
    if (a.next && !Object.hasOwn(result.animations,a.next)) {
      err(a.name, `next ссылается на несуществующую анимацию "${a.next}"`);
      a.next = null;
    }
  }

  for (const s of states) {
    if (!result.animations[s] && !(s in anims)) warn(s, 'нет анимации для этого состояния — будет заглушка');
  }

  // Optional visual-only transitions. Never allow a user manifest to
  // delay movement, falling, grabbing or another physical interruption.
  if (json.transitions !== undefined) {
    const allowed = new Set(['idle:sit','sit:idle','idle:sleep','sit:sleep','sleep:wake']);
    result.transitions = {};
    if (!json.transitions || typeof json.transitions !== 'object' || Array.isArray(json.transitions)) {
      err(null, 'transitions должен быть объектом');
    } else for (const [key, name] of Object.entries(json.transitions)) {
      const a = typeof name === 'string' ? result.animations[name] : null;
      const target = key.split(':')[1];
      if (!allowed.has(key) || !a || a.variants || a.loop || a.frames/a.fps > 1 ||
          (target === 'wake' ? !!a.next : a.next !== target)) {
        warn(null, 'переход пропущен: ' + key);
        continue;
      }
      result.transitions[key] = name;
    }
  }

  let files = [];
  try { files = fs.readdirSync(dir); } catch { /* folder missing: already reported */ }
  for (const f of files) {
    if (f.toLowerCase().endsWith('.png') && !used.has(f.toLowerCase())) warn(null, `файл ${f} не используется ни одной анимацией`);
  }

  return result;
}

export function formatProblems(problems) {
  if (!problems.length) return 'спрайты: всё в порядке';
  const errors = problems.filter(p => p.level === 'error').length;
  const lines = problems
    .slice()
    .sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
    .map(p => `  ${p.level === 'error' ? 'ОШИБКА' : 'внимание'}  ${p.anim ? p.anim + ': ' : ''}${p.msg}`);
  return `спрайты: ошибок ${errors}, предупреждений ${problems.length - errors}\n${lines.join('\n')}`;
}
