// Keep one previous aggregate, not a time series. Never archive arbitrary
// fields from a profile. No durable behavioural state lives here.
import fs from 'node:fs';
import path from 'node:path';
import {mergeStats} from './animation-stats.js';
const MAX_BYTES=256*1024;
export class StatsStore{
  constructor(dir,log=console.log){
    this.file=path.join(dir,'animation-stats.json');
    this.previous=path.join(dir,'animation-stats.previous.json');
    this.total={version:1,tracks:Object.create(null),scenes:Object.create(null),
      effects:Object.create(null),activities:Object.create(null)};
    this.log=log;this.archived=false;this.warned=false;
  }
  write(file,value){
    const data=JSON.stringify(value);
    if(Buffer.byteLength(data)>MAX_BYTES)throw Error('превышен размер агрегата');
    fs.writeFileSync(file+'.tmp',data,{encoding:'utf8',mode:0o600});
    fs.renameSync(file+'.tmp',file);
  }
  save(delta,allowed){
    mergeStats(this.total,delta,allowed);
    try{
      if(!this.archived){
        let raw=null;
        try{
          if(fs.statSync(this.file).size<=MAX_BYTES)raw=JSON.parse(fs.readFileSync(this.file,'utf8'));
        }catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError))throw e;}
        if(raw?.version===1){
          const clean={version:1,tracks:Object.create(null),scenes:Object.create(null),effects:Object.create(null),activities:Object.create(null)};
          // A whole previous session can span days; keep only valid fields.
          mergeStats(clean,raw,Object.keys(raw.tracks??{}).slice(0,256),1e9);
          if(Object.keys(clean.tracks).length)this.write(this.previous,clean);
        }
        this.archived=true;
      }
      this.write(this.file,this.total);
      return true;
    }catch(e){
      if(!this.warned){this.warned=true;this.log('статистика анимаций: '+e.message);}
      return false;
    }
  }
}
