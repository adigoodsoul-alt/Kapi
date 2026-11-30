import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

// Exact file inventory, including unexpected files. A modified/incomplete
// set, directory or junction is never considered a known stock pack.
export function spriteFingerprint(dir){
  try{
    if(!fs.lstatSync(dir).isDirectory())return null;
    const entries=fs.readdirSync(dir,{withFileTypes:true});
    if(!entries.length||entries.some(e=>!e.isFile()))return null;
    const files=entries.map(e=>e.name).sort().map(name=>[name,
      createHash('sha256').update(fs.readFileSync(path.join(dir,name))).digest('hex')]);
    return createHash('sha256').update(JSON.stringify(files)).digest('hex');
  }catch{return null;}
}

// Existing directories, including incomplete/custom sets, belong to the
// user. Only a genuinely new directory receives the bundled default pack.
export function resolveProfileSprites(source,profile,log=console.log,previousFingerprint=null,priorRC3Fingerprint=null){
  const legacy=path.join(profile,'sprites');
  const upgraded=path.join(profile,'sprites-rc3');
  // RC3 uses a separate directory for its stock pack. Never rename or
  // overwrite the old directory; an older executable can still use it.
  const known=typeof previousFingerprint==='string'&&/^[0-9a-f]{64}$/.test(previousFingerprint);
  let mine=known&&(fs.existsSync(upgraded)||!fs.existsSync(legacy)||
    spriteFingerprint(legacy)===previousFingerprint)?upgraded:legacy;
  // RC5 has new authored art. Only switch a byte-identical stock pack,
  // never a user's edited RC3/RC4 artwork. Keep both prior directories.
  if(known&&/^[0-9a-f]{64}$/.test(priorRC3Fingerprint??'')&&mine===upgraded){
    const newest=path.join(profile,'sprites-rc5');
    if(fs.existsSync(newest)||!fs.existsSync(upgraded)||
        spriteFingerprint(upgraded)===priorRC3Fingerprint)mine=newest;
  }
  let staging;
  try{
    if(fs.existsSync(mine))return mine;
    fs.mkdirSync(profile,{recursive:true});
    staging=fs.mkdtempSync(path.join(profile,'.sprites-init-'));
    for(const entry of fs.readdirSync(source,{withFileTypes:true})){
      if(entry.isFile()&&(entry.name==='manifest.json'||entry.name.endsWith('.png')))
        fs.copyFileSync(path.join(source,entry.name),path.join(staging,entry.name));
    }
    if(!fs.existsSync(path.join(staging,'manifest.json')))throw Error('нет манифеста комплекта');
    if(fs.existsSync(mine))return mine;
    fs.renameSync(staging,mine);
    staging=null;
    log('спрайты скопированы в '+mine);
    return mine;
  }catch(e){
    log('не вышло скопировать спрайты: '+e.message);
    return fs.existsSync(mine)?mine:source;
  }finally{
    if(staging)fs.rmSync(staging,{recursive:true,force:true});
  }
}
