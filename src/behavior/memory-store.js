// Main-process persistence; the simulation has no dependency on this module.
import fs from 'node:fs';
import path from 'node:path';
import { MEMORY_VERSION, normalizeMemory } from './brain.js';

export class MemoryStore {
  constructor(file, log = console.log) {
    this.file = file;
    this.log = log;
    this.readOnly = false;
    this.last = null;
    this.legacy = null;
  }

  load() {
    try {
      const source = fs.readFileSync(this.file);
      const raw = JSON.parse(source.toString('utf8'));
      // Do not downgrade profiles written by a future version.
      if (raw?.version !== MEMORY_VERSION && raw?.version !== 1) {
        this.readOnly = true;
        this.log('память: неизвестная версия, файл оставлен без изменений');
        return normalizeMemory(null);
      }
      if(raw.version===1)this.legacy=source;
      const memory = normalizeMemory(raw);
      return memory;
    } catch (e) {
      if (e.code !== 'ENOENT') {
        this.readOnly = true;
        this.log('память: файл повреждён или недоступен, оставлен без изменений');
      }
      return normalizeMemory(null);
    }
  }

  save(raw) {
    if (this.readOnly || raw?.version !== MEMORY_VERSION) return false;
    const data = JSON.stringify(normalizeMemory(raw));
    if (data === this.last) return true;
    const tmp = this.file + '.tmp';
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if(this.legacy!==null){
        // Never replace a different backup or a profile changed since load.
        if(!fs.readFileSync(this.file).equals(this.legacy))throw Error('профиль изменён после чтения');
        const backup=this.file+'.v1.bak';
        try{fs.writeFileSync(backup,this.legacy,{mode:0o600,flag:'wx'});}
        catch(e){
          if(e.code!=='EEXIST'||!fs.readFileSync(backup).equals(this.legacy))throw e;
        }
      }
      fs.writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.file);
      this.legacy=null;
      this.last = data;
      return true;
    } catch (e) {
      this.log(`память не сохранена: ${e.message}`);
      return false;
    }
  }
}
