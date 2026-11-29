// Test the actual portable executable, not the source Electron entrypoint.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {RC_VERSION} from './build-rc.js';

const dir=path.resolve(process.argv[2]??'dist/Kapi-'+RC_VERSION+'-win-x64');
const info=JSON.parse(fs.readFileSync(path.join(dir,'release-info.json'),'utf8'));
const bundle=path.join(dir,'resources','app','sprites');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const hashes=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,hash(path.join(d,n))]));
const expected=Object.fromEntries(info.sprites.map(f=>[f.name,f.sha256]));
assert.deepEqual(hashes(bundle),expected);
const work=fs.mkdtempSync(path.join(path.dirname(dir),'rc-check-'));
const persona={shyness:.5,laziness:.5,curiosity:.5,playfulness:.5,seed:1};
for(const scenario of ['fresh','legacy']){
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
  const env={...process.env,KAPI_SELFTEST:'8',KAPI_PERF:'1',KAPI_PREVIEW:'1'};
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
  assert.match(result.out,/спрайты: всё в порядке/);
  assert.doesNotMatch(result.out,/сбой в/i);
  assert.doesNotMatch(result.err,/Uncaught|TypeError|ReferenceError|SyntaxError|Unhandled/i);
  const samples=result.out.split(/\r?\n/).filter(l=>l.startsWith('PERF ')).map(l=>JSON.parse(l.slice(5)));
  assert.ok(samples.length>=3);
  assert.ok(samples.every(s=>s.uia.alive&&s.uia.heartbeats>0),'UIA missing');
  assert.equal(fs.existsSync(path.join(profile,'autostart.json')),false);
  assert.equal(hash(path.join(profile,'personality.json')),personalityHash);
  assert.deepEqual(hashes(path.join(profile,'sprites')),original??expected);
  if(scenario==='legacy'){
    assert.deepEqual(fs.readFileSync(path.join(profile,'brain-memory.json.v1.bak')),old);
    const memory=JSON.parse(fs.readFileSync(path.join(profile,'brain-memory.json'),'utf8'));
    assert.equal(memory.version,2);assert.equal(memory.trust,.72);
  }
  console.log(scenario+': packaged RC, UIA, assets, profile PASS');
}
assert.deepEqual(hashes(bundle),expected);
console.log('RC smoke PASS: '+work);
