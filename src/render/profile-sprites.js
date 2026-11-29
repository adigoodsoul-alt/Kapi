import fs from 'node:fs';
import path from 'node:path';

// Existing directories, including incomplete/custom sets, belong to the
// user. Only a genuinely new directory receives the bundled default pack.
export function resolveProfileSprites(source,profile,log=console.log){
  const mine=path.join(profile,'sprites');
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
