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
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      // Do not downgrade profiles written by a future version.
      if (raw?.version !== MEMORY_VERSION) {
        this.readOnly = true;
        this.log('память: неизвестная версия, файл оставлен без изменений');
        return normalizeMemory(null);
      }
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
      fs.writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.file);
      this.last = data;
      return true;
    } catch (e) {
      this.log(`память не сохранена: ${e.message}`);
      return false;
    }
  }
}
