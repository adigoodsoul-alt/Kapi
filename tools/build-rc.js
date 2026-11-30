// Offline Windows x64 portable candidate, assembled from locked local
// runtime files. No installer, no network, no modification of legacy assets.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {buildMasterPreview} from './master-art.js';
import {loadSprites} from '../src/render/manifest.js';
import {STATES} from '../src/behavior/states.js';
import {spriteFingerprint} from '../src/render/profile-sprites.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const RC_VERSION=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
export function buildRC(destination){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('Windows x64 required');
  const out=path.resolve(destination);
  if(fs.existsSync(out))throw Error('destination exists: '+out);
  const runtime=path.join(root,'node_modules','electron','dist');
  const modules=path.join(root,'node_modules');
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
  if(lock.version!==pkg.version||lock.packages['']?.version!==pkg.version)throw Error('root version lock mismatch');
  for(const name of ['electron','koffi','@koromix/koffi-win32-x64']){
    const installed=JSON.parse(fs.readFileSync(path.join(modules,name,'package.json'),'utf8')).version;
    if(installed!==lock.packages['node_modules/'+name]?.version)throw Error('lock mismatch: '+name);
  }
  fs.mkdirSync(out,{recursive:false});
  for(const item of fs.readdirSync(runtime,{withFileTypes:true})){
    if(item.name==='debug.log')continue;
    const target=item.name==='electron.exe'?'Kapi.exe':item.name;
    fs.cpSync(path.join(runtime,item.name),path.join(out,target),{recursive:true,errorOnExist:true,
      filter:src=>path.basename(src)!=='default_app.asar'});
  }
  const resources=path.join(out,'resources');
  const app=path.join(resources,'app');
  fs.mkdirSync(app);
  fs.cpSync(path.join(root,'src'),path.join(app,'src'),{recursive:true});
  const sprites=buildMasterPreview(path.join(app,'sprites'),{lift:true});
  const set=loadSprites(sprites,STATES);
  if(set.problems.length||!set.emotionEffects||!set.alignedProps||!set.visualFinal4||
      Object.values(set.animations).some(a=>a.file&&(a.frameW!==64||a.frameH!==64)))
    throw Error('invalid RC art');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-rc2-fingerprint-'));
  let previousFingerprint,priorRC3Fingerprint;
  try{
    const prior=buildMasterPreview(path.join(temp,'sprites'),{polished:true});
    previousFingerprint=spriteFingerprint(prior);
    if(!previousFingerprint)throw Error('could not fingerprint prior stock pack');
    const rc3=buildMasterPreview(path.join(temp,'rc3'),{final4:true});
    priorRC3Fingerprint=spriteFingerprint(rc3);
    if(!priorRC3Fingerprint)throw Error('could not fingerprint RC3 stock pack');
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
  const appModules=path.join(app,'node_modules');
  for(const name of ['koffi','@koromix/koffi-win32-x64']){
    const target=path.join(appModules,name);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.cpSync(path.join(modules,name),target,{recursive:true});
  }
  const {name,description,author,main,type,dependencies}=pkg;
  fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({
    name,description,author,main,type,dependencies,version:RC_VERSION,productName:'Kapi',private:true,kapiManagedProfile:true,
    kapiPreviousSpriteFingerprint:previousFingerprint,kapiPriorRC3Fingerprint:priorRC3Fingerprint
  },null,2));
  const files=fs.readdirSync(sprites).sort().map(name=>({name,sha256:createHash('sha256').update(fs.readFileSync(path.join(sprites,name))).digest('hex')}));
  fs.writeFileSync(path.join(out,'release-info.json'),JSON.stringify({version:RC_VERSION,architecture:'win32-x64',animations:Object.keys(set.animations).length,
    previousFingerprint,priorRC3Fingerprint,sprites:files},null,2));
  return out;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log(buildRC(process.argv[2]??path.join(root,'dist','Kapi-'+RC_VERSION+'-win-x64')));
}
