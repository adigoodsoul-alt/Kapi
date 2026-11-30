// Test the actual portable executable, not the source Electron entrypoint.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {RC_VERSION} from './build-rc.js';
import {buildMasterPreview} from './master-art.js';
import {spriteFingerprint} from '../src/render/profile-sprites.js';

const dir=path.resolve(process.argv[2]??'dist/Kapi-'+RC_VERSION+'-win-x64');
const info=JSON.parse(fs.readFileSync(path.join(dir,'release-info.json'),'utf8'));
const bundle=path.join(dir,'resources','app','sprites');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hashes=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,hash(path.join(d,n))]));
const expected=Object.fromEntries(info.sprites.map(f=>[f.name,f.sha256]));
assert.deepEqual(hashes(bundle),expected);
const work=fs.mkdtempSync(path.join(path.dirname(dir),'rc-check-'));
const prior=buildMasterPreview(path.join(work,'rc2-stock-fixture'),{polished:true});
const rc3=buildMasterPreview(path.join(work,'rc3-stock-fixture'),{final4:true});
assert.equal(spriteFingerprint(rc3),info.priorRC3Fingerprint);
const realRC4=path.resolve('dist/Kapi-2.0.0-rc.4-win-x64/resources/app/sprites');
if(fs.existsSync(realRC4))assert.equal(spriteFingerprint(realRC4),info.priorRC3Fingerprint);
const realRC5=path.resolve('dist/Kapi-2.0.0-rc.5-win-x64/resources/app/sprites');
if(fs.existsSync(realRC5))assert.deepEqual(hashes(realRC5),expected);
assert.equal(spriteFingerprint(prior),info.previousFingerprint);
const realPrior=path.resolve('dist/Kapi-2.0.0-rc.2-win-x64/resources/app/sprites');
if(fs.existsSync(realPrior))assert.equal(spriteFingerprint(realPrior),info.previousFingerprint);
const persona={shyness:.5,laziness:.5,curiosity:.5,playfulness:.5,seed:1};
for(const scenario of ['fresh','legacy','rc2-stock','rc2-custom','rc4-stock','rc4-custom','rc5-stock']){
  const profile=path.join(work,scenario);
  fs.mkdirSync(profile);
  fs.writeFileSync(path.join(profile,'personality.json'),JSON.stringify(persona));
  const personalityHash=hash(path.join(profile,'personality.json'));
  const old=Buffer.from('{"version":1,"trust":0.72,"rest":[60,0,0]}');
  let original;
  if(scenario==='legacy'){
    fs.cpSync(path.resolve('sprites'),path.join(profile,'sprites'),{recursive:true});
    fs.writeFileSync(path.join(profile,'sprites','user-note.txt'),'custom resource, preserve');
    original=hashes(path.join(profile,'sprites'));
    fs.writeFileSync(path.join(profile,'brain-memory.json'),old);
  }
  if(scenario.startsWith('rc2-')){
    fs.cpSync(prior,path.join(profile,'sprites'),{recursive:true});
    if(scenario==='rc2-custom')fs.writeFileSync(path.join(profile,'sprites','user-note.txt'),'custom resource, preserve');
    original=hashes(path.join(profile,'sprites'));
    fs.writeFileSync(path.join(profile,'brain-memory.json'),'{"version":2,"trust":0.72,"rest":[60,0,0]}');
  }
  const oldFolder=scenario==='rc5-stock'?'sprites-rc5':scenario.startsWith('rc4-')?'sprites-rc3':'sprites';
  if(scenario.startsWith('rc4-')){
    fs.cpSync(rc3,path.join(profile,oldFolder),{recursive:true});
    if(scenario==='rc4-custom')fs.writeFileSync(path.join(profile,oldFolder,'user-note.txt'),'custom resource, preserve');
    original=hashes(path.join(profile,oldFolder));
    fs.writeFileSync(path.join(profile,'brain-memory.json'),'{"version":2,"trust":0.72,"rest":[60,0,0]}');
  }
  if(scenario==='rc5-stock'){
    fs.cpSync(bundle,path.join(profile,oldFolder),{recursive:true});
    original=hashes(path.join(profile,oldFolder));
    fs.writeFileSync(path.join(profile,'brain-memory.json'),'{"version":2,"trust":0.72,"rest":[60,0,0]}');
  }
  const env={...process.env,KAPI_SELFTEST:'8',KAPI_PERF:'1',KAPI_PREVIEW:'1',KAPI_TEST_NO_CONTACT:'1'};
  for(const key of ['ELECTRON_RUN_AS_NODE','KAPI_SPRITES','KAPI_NO_UIA','KAPI_DEBUG','KAPI_TEST_RENDERER_CRASH'])delete env[key];
  const result=await new Promise((resolve,reject)=>{
    const child=spawn(path.join(dir,'Kapi.exe'),[`--user-data-dir=${profile}`],{env,cwd:dir,windowsHide:true});
    let out='',err='';
    child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
    const timer=setTimeout(()=>{child.kill();reject(Error('RC timeout'));},50000);
    child.on('error',e=>{clearTimeout(timer);reject(e);});
    child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});
  });
  fs.writeFileSync(path.join(work,scenario+'.log'),result.out+'\n'+result.err);
  assert.equal(result.code,0,result.out+'\n'+result.err);
  assert.ok(result.out.includes('selftest packaged=true version='+RC_VERSION),result.out);
  assert.match(result.out,/selftest ok/);
  assert.match(result.out,/selftest contact disabled/);
  assert.match(result.out,/спрайты: всё в порядке/);
  assert.doesNotMatch(result.out,/сбой в/i);
  assert.doesNotMatch(result.err,/Uncaught|TypeError|ReferenceError|SyntaxError|Unhandled/i);
  const samples=result.out.split(/\r?\n/).filter(l=>l.startsWith('PERF ')).map(l=>JSON.parse(l.slice(5)));
  assert.ok(samples.length>=3);
  assert.ok(samples.every(s=>s.uia.alive&&s.uia.heartbeats>0),'UIA missing');
  assert.equal(fs.existsSync(path.join(profile,'autostart.json')),false);
  assert.equal(hash(path.join(profile,'personality.json')),personalityHash);
  const upgraded=['fresh','rc2-stock','rc4-stock','rc5-stock'].includes(scenario);
  const selected=path.join(profile,upgraded?'sprites-rc5':oldFolder);
  assert.ok(result.out.includes('спрайты: '+selected),result.out);
  assert.deepEqual(hashes(selected),upgraded?expected:original);
  if(original)assert.deepEqual(hashes(path.join(profile,oldFolder)),original);
  if(!upgraded)assert.equal(fs.existsSync(path.join(profile,'sprites-rc5')),false);
  if(scenario==='legacy'){
    assert.deepEqual(fs.readFileSync(path.join(profile,'brain-memory.json.v1.bak')),old);
    const memory=JSON.parse(fs.readFileSync(path.join(profile,'brain-memory.json'),'utf8'));
    assert.equal(memory.version,2);assert.equal(memory.trust,.72);
  }
  if(scenario.startsWith('rc2-')||scenario.startsWith('rc4-')||scenario==='rc5-stock'){
    const memory=JSON.parse(fs.readFileSync(path.join(profile,'brain-memory.json'),'utf8'));
    assert.equal(memory.version,2);assert.equal(memory.trust,.72);
    assert.equal(fs.existsSync(path.join(profile,'brain-memory.json.v1.bak')),false);
  }
  const stats=JSON.parse(fs.readFileSync(path.join(profile,'animation-stats.json'),'utf8'));
  assert.equal(stats.version,1);
  assert.ok(Object.keys(stats.tracks).length>0,'no visible tracks counted');
  assert.ok(Object.values(stats.tracks).every(r=>Number.isSafeInteger(r.starts)&&r.seconds>=0));
  assert.ok(stats.activities&&Object.keys(stats.activities).length>0,'no activity counters');
  assert.ok(stats.effects&&typeof stats.effects==='object');
  console.log(scenario+': packaged RC, UIA, assets, profile PASS');
}
assert.deepEqual(hashes(bundle),expected);
console.log('RC smoke PASS: '+work);
