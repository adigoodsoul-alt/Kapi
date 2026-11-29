// Local, opt-in measurement. No telemetry, no input injection, no real profile.
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {buildMasterPreview} from './master-art.js';

const electron=createRequire(import.meta.url)('electron');
const seconds=Number(process.argv[2]??20);
if(!Number.isInteger(seconds)||seconds<10||seconds>7200)throw Error('seconds: 10..7200');
const mode=process.argv[3]??'both';
if(!['overlay','preview','both'].includes(mode))throw Error('mode: overlay | preview | both');
const gpu=process.argv.includes('--gpu');
const uia=process.argv.includes('--uia');
const packaged=process.argv.includes('--rc3');
const executable=packaged?path.resolve('dist/Kapi-2.0.0-rc.3-win-x64/Kapi.exe'):electron;
if(packaged&&!fs.existsSync(executable))throw Error('RC3 executable not found');
const root=path.resolve('dist','perf-'+Date.now());
fs.mkdirSync(root,{recursive:true});
const sprites=packaged?null:buildMasterPreview(path.join(root,'sprites'),{polished:true});
const personality={shyness:.5,laziness:.5,curiosity:.5,playfulness:.5,seed:1};
for(const preview of mode==='both'?[false,true]:[mode==='preview']){
  const profile=path.join(root,preview?'preview-profile':'overlay-profile');
  fs.mkdirSync(profile,{recursive:true});
  fs.writeFileSync(path.join(profile,'personality.json'),JSON.stringify(personality));
  const env={...process.env,KAPI_SELFTEST:String(seconds),
    KAPI_NO_UIA:'1',KAPI_PERF:'1'};
  if(sprites)env.KAPI_SPRITES=sprites;else delete env.KAPI_SPRITES;
  delete env.KAPI_TEST_RENDERER_CRASH;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.KAPI_DEBUG;
  if(uia)delete env.KAPI_NO_UIA;
  if(preview)env.KAPI_PREVIEW='1';else delete env.KAPI_PREVIEW;
  const result=await new Promise((resolve,reject)=>{
    const args=packaged?[]:['.'];
    const child=spawn(executable,[...args,`--user-data-dir=${profile}`],{env,windowsHide:true});
    let out='',err='',pending='';
    let gpuJob=null;
    child.stdout.on('data',d=>{
      out+=d;pending+=d;
      const lines=pending.split(/\r?\n/);pending=lines.pop();
      for(const line of lines){
        if(!gpu||gpuJob||!line.startsWith('PERF '))continue;
        const sample=JSON.parse(line.slice(5));
        if(Array.isArray(sample.pids)&&sample.pids.length)gpuJob=sampleGpu(sample.pids);
      }
    });child.stderr.on('data',d=>err+=d);
    const timer=setTimeout(()=>{child.kill();reject(Error('benchmark timeout'));},(seconds+45)*1000);
    child.on('error',e=>{clearTimeout(timer);reject(e);});
    child.on('close',async code=>{clearTimeout(timer);resolve({code,out,err,gpu:gpuJob?await gpuJob:null});});
  });
  fs.writeFileSync(path.join(root,preview?'preview.log':'overlay.log'),result.out+'\n'+result.err);
  if(result.code!==0||!result.out.includes('selftest ok')||/сбой в/i.test(result.out)||
      /Uncaught|TypeError|ReferenceError|SyntaxError|Unhandled/i.test(result.err))
    throw Error('benchmark failed: '+result.out);
  const samples=result.out.split(/\r?\n/).filter(l=>l.startsWith('PERF ')).map(l=>JSON.parse(l.slice(5)));
  if(samples.length<3)throw Error('insufficient samples');
  if(packaged&&!result.out.includes('selftest packaged=true version=2.0.0-rc.3'))throw Error('wrong packaged version');
  for(const s of samples)for(const k of ['cpuPercentSum','workingMiB','privateMiB','gpuProcessCPU'])
    if(!Number.isFinite(s[k])||s[k]<0)throw Error('invalid metric: '+k);
  const mean=k=>samples.reduce((n,s)=>n+s[k],0)/samples.length;
  const worker=samples.map(s=>s.uia?.perf).filter(Boolean);
  const first=worker[0],last=worker.at(-1);
  const continuous=first&&last&&worker.every(s=>s.pid===first.pid)&&last.ms>first.ms;
  const summary={preview,uia,packaged,seconds,samples:samples.length,logicalCPU:samples[0].logicalCPU,
    cpuPercentSum:mean('cpuPercentSum'),workingMiB:mean('workingMiB'),
    privateMiB:mean('privateMiB'),firstPrivateMiB:samples[0].privateMiB,
    lastPrivateMiB:samples.at(-1).privateMiB,peakPrivateMiB:Math.max(...samples.map(s=>s.privateMiB)),
    gpuProcessCPU:mean('gpuProcessCPU'),gpuEngine:result.gpu,
    uiaSamples:samples.filter(s=>s.uia?.alive).length,
    uiaIncludedInElectron:samples.filter(s=>s.uia?.included).length,
    uiaHeartbeats:samples.at(-1).uia?.heartbeats??0,
    uiaRssMiB:worker.length?worker.reduce((n,s)=>n+s.rssMiB,0)/worker.length:null,
    uiaCpuOneCorePercent:continuous?(last.cpuUs-first.cpuUs)/(last.ms-first.ms)/10:null};
  fs.writeFileSync(path.join(root,preview?'preview.json':'overlay.json'),JSON.stringify({summary,samples},null,2));
  console.log(JSON.stringify(summary));
}
console.log(root);

// A diagnostic-only sample of Windows GPU engines attributed to the app's
// own PIDs. A missing counter is unknown, not zero utilization.
function sampleGpu(pids){
  return new Promise(resolve=>{
    const ids=pids.filter(n=>Number.isSafeInteger(n)&&n>0);
    if(!ids.length)return resolve({available:false,reason:'no process IDs'});
    const script=`
      $ids=@(${ids.join(',')})
      try {
        $sample=Get-Counter -Counter '\\GPU Engine(*)\\Utilization Percentage' -SampleInterval 1 -MaxSamples 2 -ErrorAction Stop | Select-Object -Last 1
        $values=@($sample.CounterSamples | Where-Object { $_.InstanceName -match '^pid_(\\d+)_' -and $ids -contains [int]$Matches[1] -and $_.Status -eq 0 })
        if(!$values.Count){throw 'no matching GPU engine counters'}
        $engines=@($values | Group-Object { $_.InstanceName -replace '^pid_\\d+_','' } | ForEach-Object { ($_.Group | Measure-Object CookedValue -Sum).Sum })
        @{available=$true;matchingCounters=$values.Count;peakEnginePercent=($engines|Measure-Object -Maximum).Maximum}|ConvertTo-Json -Compress
      } catch { @{available=$false;reason=$_.Exception.Message}|ConvertTo-Json -Compress }
    `;
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true});
    let out='';
    child.stdout.on('data',d=>out+=d);
    child.stderr.resume();
    const timer=setTimeout(()=>{child.kill();resolve({available:false,reason:'GPU counter timeout'});},15000);
    child.on('error',e=>{clearTimeout(timer);resolve({available:false,reason:e.message});});
    child.on('close',()=>{clearTimeout(timer);try{resolve(JSON.parse(out.trim()));}catch{resolve({available:false,reason:'GPU counter returned no JSON'});}});
  });
}
