// The application itself starts, survives a few seconds and shuts down
// cleanly - with no sprites at all, and with a manifest full of mistakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { buildMasterPreview } from '../tools/master-art.js';

const electron = createRequire(import.meta.url)('electron');
const root = path.resolve('.');
// Our own failures, as opposed to Chromium's usual chatter about GPU caches.
const CRASH = /Uncaught|TypeError|ReferenceError|SyntaxError|Unhandled|not a function|cannot read/i;

function runApp(spritesDir, seconds = 4, preview = false, memory = null, crash = false) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, KAPI_SPRITES: spritesDir, KAPI_SELFTEST: String(seconds), KAPI_TEST_NO_CONTACT:'1' };
    // Some terminals export this; it would run Electron as plain Node.
    delete env.ELECTRON_RUN_AS_NODE;
    if(crash)env.KAPI_TEST_RENDERER_CRASH='1';else delete env.KAPI_TEST_RENDERER_CRASH;
    if (preview) env.KAPI_PREVIEW = '1';
    else delete env.KAPI_PREVIEW;
    // Own profile: do not touch the real personality, and do not fight a
    // running copy of the pet over the browser cache directory.
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-profile-'));
    const memoryFile = path.join(profile, 'brain-memory.json');
    if (memory) fs.writeFileSync(memoryFile, JSON.stringify(memory));
    const child = spawn(electron, ['.', `--user-data-dir=${profile}`], { cwd: root, env, windowsHide: true });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    const timer = setTimeout(() => { child.kill(); reject(new Error(`app did not exit\n${out}\n${err}`)); }, (seconds + 40) * 1000);
    child.on('error', reject);
    child.on('exit', code => {
      clearTimeout(timer);
      let savedMemory = null;
      try { savedMemory = JSON.parse(fs.readFileSync(memoryFile, 'utf8')); } catch { /* reported by test */ }
      let backup=null;
      try {backup=JSON.parse(fs.readFileSync(memoryFile+'.v1.bak','utf8'));}catch{}
      resolve({ code, out, err, savedMemory, backup });
    });
  });
}

test('starts with an empty sprite folder', { timeout: 90_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-empty-'));
  const { code, out, err } = await runApp(dir);
  assert.match(out, /selftest ok/, `app did not reach the end\n${out}\n${err}`);
  assert.equal(code, 0);
  assert.match(out, /нет файла/, 'the missing manifest was not reported');
  assert.doesNotMatch(err, CRASH, err);
  assert.doesNotMatch(out, /сбой в/i, out);
});

test('starts with a manifest full of mistakes', { timeout: 90_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-broken-'));
  fs.writeFileSync(path.join(dir, 'walk.png'), PNG.sync.write(new PNG({ width: 50, height: 16 })));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
    scale: -2,
    animations: {
      walk: { frames: 7 },                   // 50 is not divisible by 7
      run: { frames: 4 },                    // no run.png
      idle: { variants: ['nope'] },          // unknown variant
      sit: { frames: 2, loop: false, next: 'nowhere' },
      eat: { frmaes: 3 },                    // typo
    },
  }));
  const { code, out, err } = await runApp(dir);
  assert.match(out, /selftest ok/, `app did not reach the end\n${out}\n${err}`);
  assert.equal(code, 0);
  assert.match(out, /ОШИБКА/);
  assert.doesNotMatch(err, CRASH, err);
  assert.doesNotMatch(out, /сбой в/i, out);
});

test('starts with the real sprites and opens the animation preview', { timeout: 90000 }, async () => {
  const { code, out, err, savedMemory, backup } = await runApp(path.join(root, 'sprites'), 5, true,
    { version: 1, trust: 0.72, rest: [60, 0, 0], extra: 'discard' });
  assert.match(out, /selftest ok/, `app did not reach the end\n${out}\n${err}`);
  assert.equal(code, 0);
  assert.match(out, /спрайты: всё в порядке/);
  assert.doesNotMatch(err, CRASH, err);
  assert.doesNotMatch(out, /сбой в/i, out);
  assert.deepEqual(Object.keys(savedMemory).sort(), ['habits', 'rest', 'trust', 'version']);
  assert.equal(savedMemory.version, 2);
  assert.deepEqual(backup,{version:1,trust:0.72,rest:[60,0,0],extra:'discard'});
  assert.equal(savedMemory.habits.bins.length,6);
  assert.equal(savedMemory.trust, 0.72);
  assert.ok(savedMemory.rest[0] >= 50);
});

test('starts with an isolated Master V2 preview and legacy fallbacks', { timeout: 90000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kapi-master-app-'));
  try {
    const { code, out, err } = await runApp(buildMasterPreview(path.join(dir, 'sprites')), 5, true);
    assert.equal(code, 0);
    assert.match(out, /selftest ok/, out + '\n' + err);
    assert.match(out, /спрайты: всё в порядке/);
    assert.doesNotMatch(err, CRASH, err);
    assert.doesNotMatch(out, /сбой в/i, out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('starts with the imported approved-art preview and compatible fallbacks', { timeout: 90000 }, async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-approved-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{approved:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with expressive artwork and independent effects in preview', { timeout: 90000 }, async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-expressive-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{expressive:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with approved daily artwork and the combined preview', { timeout: 90000 }, async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-daily-approved-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{approvedDaily:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with polished artwork, frame attachments and the combined preview', { timeout: 90000 }, async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-polished-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{polished:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('recovers a deliberately crashed overlay renderer in an isolated profile', {timeout:90000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-recovery-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{polished:true}),8,false,null,true);
    assert.equal(code,0);
    assert.match(out,/selftest: forced renderer loss/);
    assert.match(out,/оверлей: восстановление/);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.doesNotMatch(out,/сбой в|предел перезапусков/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with Visual Final 1 and the new rest/rare animation catalog', {timeout:90000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final1-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{final1:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with Visual Final 2 and its six independent body tracks', {timeout:90000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final2-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{final2:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with Visual Final 3, seated turn and extended effects', {timeout:90000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final3-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{final3:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('starts with Visual Final 4, both turns and only modern fallbacks', {timeout:90000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-final4-app-'));
  try{
    const {code,out,err}=await runApp(buildMasterPreview(path.join(dir,'sprites'),{final4:true}),5,true);
    assert.equal(code,0);
    assert.match(out,/selftest ok/,out+'\n'+err);
    assert.match(out,/спрайты: всё в порядке/);
    assert.doesNotMatch(err,CRASH,err);
    assert.doesNotMatch(out,/сбой в/i,out);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
