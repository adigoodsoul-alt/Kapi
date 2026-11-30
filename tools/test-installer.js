// Execute the actual setup and maintenance binaries in a strictly isolated
// TEMP directory; the real install, HKCU, shortcuts and live profile are untouched.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {RC_VERSION} from './build-rc.js';

const setup=path.resolve('dist/Kapi-Setup-'+RC_VERSION+'.exe');
const pack=path.resolve('dist/Kapi-'+RC_VERSION+'-win-x64');
const root=path.join(os.tmpdir(),'KapiSetupTest-'+randomUUID().replaceAll('-',''));
const work=fs.mkdtempSync(path.resolve('dist/setup-check-'));
const profile=path.join(work,'profile');
fs.mkdirSync(profile);
const helper=path.join(work,'Kapi-Maintenance.exe');
const app=path.join(root,'app'),previous=path.join(root,'previous');
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function inventory(dir){
  const rows={};
  function walk(d){
    for(const entry of fs.readdirSync(d,{withFileTypes:true})){
      const f=path.join(d,entry.name);
      if(entry.isDirectory())walk(f);
      else if(entry.isFile())rows[path.relative(dir,f).replaceAll('\\','/')]=sha(f);
      else throw Error('unexpected file type '+f);
    }
  }
  walk(dir);return rows;
}
const run=(exe,args,env=process.env)=>new Promise((resolve,reject)=>{
  const child=spawn(exe,args,{env,windowsHide:true});
  let out='',err='';
  child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
  const timer=setTimeout(()=>{child.kill();reject(Error('timeout '+exe));},120000);
  child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',code=>{clearTimeout(timer);resolve({code,out,err});});
});
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
async function operation(exe,action,expect=0){
  const result=await run(exe,['--test-root',root,action],env);
  fs.appendFileSync(path.join(work,'operations.log'),action+' '+result.code+'\n'+result.out+'\n'+result.err+'\n');
  assert.equal(result.code,expect,result.out+'\n'+result.err);
}
try{
  const initial=inventory(pack);
  await operation(setup,'--install');
  const installed=inventory(app);
  assert.equal(fs.readFileSync(path.join(app,'install-version.txt'),'utf8'),RC_VERSION);
  const {['install-version.txt']:marker,...payload}=installed;
  assert.deepEqual(payload,initial);
  assert.ok(!fs.existsSync(previous));
  fs.copyFileSync(path.join(root,'Kapi-Maintenance.exe'),helper);
  console.log('fresh: exact payload PASS');

  const person=Buffer.from('{"shyness":0.67,"laziness":0.71,"curiosity":0.56,"playfulness":0.57,"seed":21}');
  const memory=Buffer.from('{"version":2,"trust":0.72,"rest":[60,0,0]}');
  fs.writeFileSync(path.join(profile,'personality.json'),person);
  fs.writeFileSync(path.join(profile,'brain-memory.json'),memory);
  fs.mkdirSync(path.join(profile,'sprites-rc5'));
  fs.cpSync(path.join(pack,'resources/app/sprites'),path.join(profile,'sprites-rc5'),{recursive:true});
  fs.writeFileSync(path.join(profile,'sprites-rc5','user-note.txt'),'custom sprite inventory');
  const saved=inventory(profile);
  // Distinct preceding version fixture with real executable and assets.
  fs.writeFileSync(path.join(app,'install-version.txt'),'1.9.9');
  const pkg=path.join(app,'resources/app/package.json');
  const p=JSON.parse(fs.readFileSync(pkg));p.version='1.9.9';fs.writeFileSync(pkg,JSON.stringify(p));
  fs.writeFileSync(path.join(app,'old-version-only.txt'),'previous package sentinel');
  const old=inventory(app);
  await operation(setup,'--install');
  assert.deepEqual(inventory(app),installed);
  assert.deepEqual(inventory(previous),old);
  assert.deepEqual(inventory(profile),saved);
  console.log('update: replace old payload, retain rollback and profile PASS');
  await operation(helper,'--rollback');
  assert.deepEqual(inventory(app),old);
  assert.deepEqual(inventory(previous),installed);
  assert.deepEqual(inventory(profile),saved);
  console.log('rollback: exact previous bytes PASS');
  await operation(helper,'--rollback');
  assert.deepEqual(inventory(app),installed);
  assert.deepEqual(inventory(previous),old);
  console.log('restore new version PASS');
  // Simulate interruption after the old current app has moved aside and
  // before the new stage is committed, with an older rollback present.
  fs.renameSync(previous,path.join(root,'.retired'));
  fs.renameSync(app,previous);
  fs.mkdirSync(path.join(root,'.stage'));
  fs.writeFileSync(path.join(root,'.stage','partial.txt'),'incomplete');
  await operation(setup,'--install');
  assert.deepEqual(inventory(app),installed);
  assert.deepEqual(inventory(previous),installed);
  assert.ok(!fs.existsSync(path.join(root,'.stage'))&&!fs.existsSync(path.join(root,'.retired')));
  assert.deepEqual(inventory(profile),saved);
  console.log('interrupted update recovered PASS');
  const live=await run(path.join(app,'Kapi.exe'),['--user-data-dir='+profile],
    {...env,KAPI_SELFTEST:'12',KAPI_TEST_NO_CONTACT:'1',KAPI_PERF:'1',KAPI_PREVIEW:'1'});
  fs.writeFileSync(path.join(work,'installed.log'),live.out+'\n'+live.err);
  assert.equal(live.code,0,live.out+'\n'+live.err);
  assert.match(live.out,new RegExp('selftest packaged=true version='+RC_VERSION.replaceAll('.','\\.')));
  assert.match(live.out,/selftest ok/);assert.match(live.out,/selftest contact disabled/);
  assert.doesNotMatch(live.out,/сбой в/i);
  assert.deepEqual(fs.readFileSync(path.join(profile,'personality.json')),person);
  assert.equal(JSON.parse(fs.readFileSync(path.join(profile,'brain-memory.json'))).trust,.72);
  assert.equal(fs.readFileSync(path.join(profile,'sprites-rc5/user-note.txt'),'utf8'),'custom sprite inventory');
  const afterLaunch=inventory(profile);
  console.log('installed GUI, profile and custom sprites PASS');
  await operation(helper,'--uninstall');
  assert.ok(!fs.existsSync(root));
  assert.deepEqual(inventory(profile),afterLaunch);
  console.log('uninstall: files removed, separate profile byte-identical PASS');
  fs.mkdirSync(root);fs.writeFileSync(path.join(root,'unrelated.txt'),'keep');
  await operation(setup,'--install',1);
  assert.deepEqual(fs.readdirSync(root),['unrelated.txt']);
  assert.equal(fs.readFileSync(path.join(root,'unrelated.txt'),'utf8'),'keep');
  console.log('unowned directory rejected PASS');
  console.log('SETUP GATE PASS '+work);
}finally{
  // This is the one generated test directory, not an installed location.
  fs.rmSync(root,{recursive:true,force:true});
}
