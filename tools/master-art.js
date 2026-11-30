// Reconstruct the approved, normalized pixel data without relying on the
// chat image bridge, and build an isolated preview with legacy fallbacks.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import { restAnimations, restTransitions, restDir } from './rest-art.js';
import { motionAnimations, motionDir } from './motion-art.js';
import { dailyAnimations, dailyDir } from './daily-art.js';
import { rareAnimations, rareDir } from './rare-art.js';
import { motion3Animations, motion3Dir } from './motion3-art.js';
import { applyApprovedArt } from './approved-art.js';
import { applyExpressiveArt } from './expressive-art.js';
import { applyApprovedDailyArt } from './approved-daily-art.js';
import { applyPolishArt } from './polish-art.js';
import { applyFinal1Art } from './final1-art.js';
import { applyFinal2Art } from './final2-art.js';
import { applyFinal3Art } from './final3-art.js';
import { applyFinal4Art } from './final4-art.js';
import { applyLiftArt } from './lift-art.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const masterDir = path.join(root, 'art-src', 'master-v2');
export const spec = JSON.parse(fs.readFileSync(path.join(masterDir, 'master-spec.json'), 'utf8'));
const entries = [...Object.entries(spec.animations), ['canonical_idle', { frames: 1 }]];
const count = entries.reduce((sum, [, v]) => sum + v.frames, 0);
const palette = [Buffer.alloc(4), ...spec.palette.map(v => Buffer.from(v.slice(1) + 'ff', 'hex'))];

export function readMasterPixels() {
  const packed = brotliDecompressSync(Buffer.from(fs.readFileSync(path.join(masterDir, 'pixels.br64'), 'utf8'), 'base64'));
  if (packed.length !== count * 44 * 48 / 2) throw Error('master payload size');
  const pixels = Buffer.alloc(count * 64 * 64);
  let k = 0;
  for (let f = 0; f < count; f++) {
    for (let y = 20; y < 64; y++) {
      for (let x = 8; x < 56; x += 2) {
        const b = packed[k++];
        const i = f * 4096 + y * 64 + x;
        pixels[i] = b >> 4;
        pixels[i + 1] = b & 15;
      }
    }
  }
  const sha = createHash('sha256').update(pixels).digest('hex');
  if (sha !== spec.pixel_sha256) throw Error('master pixel checksum mismatch: ' + sha);
  return pixels;
}

export function writeMasterSheets() {
  const pixels = readMasterPixels();
  let f = 0;
  for (const [name, s] of entries) {
    const png = new PNG({ width: 64 * s.frames, height: 64 });
    for (let j = 0; j < s.frames; j++, f++) {
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const c = palette[pixels[f * 4096 + y * 64 + x]];
        if (!c) throw Error('invalid palette index');
        c.copy(png.data, (y * png.width + j * 64 + x) * 4);
      }
    }
    fs.writeFileSync(path.join(masterDir, name + '.png'), PNG.sync.write(png));
  }
}

// Destination MUST be new. The source and live profile are never changed.
export function buildMasterPreview(destination,{motion3=true,approved=false,expressive=false,approvedDaily=false,polished=false,final1=false,final2=false,final3=false,final4=false,lift=false}={}) {
  if(lift)final4=true;
  if(final4)final3=true;
  if(final3)final2=true;
  if(final2)final1=true;
  if(final1)polished=true;
  if(polished)approvedDaily=true;
  if(approvedDaily)expressive=true;
  if(expressive)approved=true;
  const out = path.resolve(destination);
  if (fs.existsSync(out)) throw Error('preview directory already exists: ' + out);
  const base = path.join(root, 'sprites');
  fs.mkdirSync(out, { recursive: false });
  for (const f of fs.readdirSync(base)) {
    if (f.endsWith('.png')) fs.copyFileSync(path.join(base, f), path.join(out, f));
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
  for (const [name, animation] of Object.entries(spec.animations)) {
    fs.copyFileSync(path.join(masterDir, name + '.png'), path.join(out, name + '.png'));
    manifest.animations[name] = { ...animation };
  }
  for (const [name, animation] of Object.entries(restAnimations)) {
    fs.copyFileSync(path.join(restDir, name + '.png'), path.join(out, name + '.png'));
    manifest.animations[name] = { ...animation };
  }
  manifest.animations.idle = { variants: { rest_breathe: 10, rest_blink: 2, rest_ears: 1 } };
  manifest.transitions = restTransitions;
  for (const [name, animation] of Object.entries(motionAnimations)) {
    fs.copyFileSync(path.join(motionDir, name + '.png'), path.join(out, name + '.png'));
    manifest.animations[name] = {...animation};
  }
  manifest.animations.walk_motion.stride = 24;
  for (const [name, animation] of Object.entries(dailyAnimations)) {
    fs.copyFileSync(path.join(dailyDir, name + '.png'), path.join(out, name + '.png'));
    manifest.animations[name] = {...animation};
  }
  for (const [name, animation] of Object.entries(rareAnimations)) {
    fs.copyFileSync(path.join(rareDir, name + '.png'), path.join(out, name + '.png'));
    manifest.animations[name] = {...animation};
  }
  fs.copyFileSync(path.join(masterDir,'living','living_chew.png'),path.join(out,'living_chew.png'));
  manifest.animations.living_chew={frames:8,fps:6,loop:true};
  manifest.animations.living_mandarin={file:'sit.png',frames:4,fps:3,loop:true};
  manifest.animations.living_bath={file:'sit.png',frames:4,fps:3,loop:true};
  manifest.animations.living_butterfly={file:'alert.png',frames:5,fps:5,loop:false};
  if(motion3&&!approved)for(const [name,animation] of Object.entries(motion3Animations)){
    fs.copyFileSync(path.join(motion3Dir,name+'.png'),path.join(out,name+'.png'));
    manifest.animations[name]={...animation};
  }
  if(approved)applyApprovedArt(out,manifest);
  if(expressive)applyExpressiveArt(out,manifest);
  if(approvedDaily)applyApprovedDailyArt(out,manifest);
  if(polished)applyPolishArt(out,manifest);
  if(final1)applyFinal1Art(out,manifest);
  if(final2)applyFinal2Art(out,manifest);
  if(final3)applyFinal3Art(out,manifest);
  if(final4)applyFinal4Art(out,manifest);
  if(lift)applyLiftArt(out,manifest);
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--restore') {
    writeMasterSheets();
    console.log('29 animation frames + canonical idle restored; pixel checksum OK.');
  } else if (process.argv[2] === '--preview' && process.argv[3]) {
    console.log(buildMasterPreview(process.argv[3],{motion3:!process.argv.includes('--motion2'),approved:process.argv.includes('--approved'),expressive:process.argv.includes('--expressive'),approvedDaily:process.argv.includes('--approved-daily'),polished:process.argv.includes('--polished'),final1:process.argv.includes('--final1'),final2:process.argv.includes('--final2'),final3:process.argv.includes('--final3'),final4:process.argv.includes('--final4'),lift:process.argv.includes('--lift')}));
  } else throw Error('use --restore or --preview <new-directory>');
}
