import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolveProfileSprites,spriteFingerprint} from '../src/render/profile-sprites.js';

function fixture(fn){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-profile-art-'));
  try{
    const source=path.join(root,'bundle'),profile=path.join(root,'profile');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source,'manifest.json'),'{"scale":2}');
    fs.writeFileSync(path.join(source,'idle.png'),'bundled bytes');
    fn(root,source,profile);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('fresh profile receives independent bundled art; repeat launch preserves edits',()=>fixture((root,source,profile)=>{
  const dir=resolveProfileSprites(source,profile,()=>{});
  assert.equal(dir,path.join(profile,'sprites'));
  assert.equal(fs.readFileSync(path.join(dir,'idle.png'),'utf8'),'bundled bytes');
  fs.writeFileSync(path.join(dir,'idle.png'),'my edit');
  assert.equal(resolveProfileSprites(source,profile,()=>{}),dir);
  assert.equal(fs.readFileSync(path.join(dir,'idle.png'),'utf8'),'my edit');
  assert.equal(fs.readFileSync(path.join(source,'idle.png'),'utf8'),'bundled bytes');
}));
test('even an incomplete existing sprite directory is not overwritten',()=>fixture((root,source,profile)=>{
  const dir=path.join(profile,'sprites');fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'idle.png'),'custom');
  assert.equal(resolveProfileSprites(source,profile,()=>{}),dir);
  assert.deepEqual(fs.readdirSync(dir),['idle.png']);
  assert.equal(fs.readFileSync(path.join(dir,'idle.png'),'utf8'),'custom');
}));
test('failed bundle copy leaves no partial user set and can be retried',()=>fixture((root,source,profile)=>{
  fs.rmSync(path.join(source,'manifest.json'));
  assert.equal(resolveProfileSprites(source,profile,()=>{}),source);
  assert.deepEqual(fs.readdirSync(profile),[]);
  fs.writeFileSync(path.join(source,'manifest.json'),'{}');
  assert.equal(resolveProfileSprites(source,profile,()=>{}),path.join(profile,'sprites'));
}));
test('RC3 activates a separate stock pack without replacing the old directory or later edits',()=>fixture((root,source,profile)=>{
  const old=resolveProfileSprites(source,profile,()=>{});
  const fingerprint=spriteFingerprint(old);
  fs.writeFileSync(path.join(source,'idle.png'),'new stock');
  const current=resolveProfileSprites(source,profile,()=>{},fingerprint);
  assert.equal(current,path.join(profile,'sprites-rc3'));
  assert.equal(fs.readFileSync(path.join(current,'idle.png'),'utf8'),'new stock');
  assert.equal(spriteFingerprint(old),fingerprint);
  fs.writeFileSync(path.join(current,'idle.png'),'my rc3 edit');
  assert.equal(resolveProfileSprites(source,profile,()=>{},fingerprint),current);
  assert.equal(fs.readFileSync(path.join(current,'idle.png'),'utf8'),'my rc3 edit');
  assert.equal(resolveProfileSprites(source,profile,()=>{}),old);
}));
test('RC3 refuses to switch custom, extra-file or incomplete legacy sprite directories',()=>fixture((root,source,profile)=>{
  const fingerprint=spriteFingerprint(source);
  const old=resolveProfileSprites(source,profile,()=>{});
  fs.writeFileSync(path.join(old,'idle.png'),'edited');
  assert.equal(resolveProfileSprites(source,profile,()=>{},fingerprint),old);
  fs.copyFileSync(path.join(source,'idle.png'),path.join(old,'idle.png'));
  fs.writeFileSync(path.join(old,'note.txt'),'custom');
  assert.equal(resolveProfileSprites(source,profile,()=>{},fingerprint),old);
  fs.rmSync(path.join(old,'note.txt'));
  fs.rmSync(path.join(old,'manifest.json'));
  assert.equal(resolveProfileSprites(source,profile,()=>{},fingerprint),old);
  assert.equal(fs.existsSync(path.join(profile,'sprites-rc3')),false);
}));
test('RC3 fresh profile and failed initialization keep rollback possible',()=>fixture((root,source,profile)=>{
  const fingerprint=spriteFingerprint(source);
  fs.rmSync(path.join(source,'manifest.json'));
  assert.equal(resolveProfileSprites(source,profile,()=>{},fingerprint),source);
  assert.deepEqual(fs.readdirSync(profile),[]);
  fs.writeFileSync(path.join(source,'manifest.json'),'{}');
  assert.equal(resolveProfileSprites(source,profile,()=>{},fingerprint),path.join(profile,'sprites-rc3'));
  assert.equal(fs.existsSync(path.join(profile,'sprites')),false);
}));
test('RC5 installs new lift art separately only from exact previous stock artwork',()=>fixture((root,source,profile)=>{
  const old=resolveProfileSprites(source,profile,()=>{},'a'.repeat(64));
  assert.equal(old,path.join(profile,'sprites-rc3'));
  const stock=spriteFingerprint(old);
  fs.writeFileSync(path.join(source,'idle.png'),'new lift art');
  fs.writeFileSync(path.join(old,'note.txt'),'custom');
  assert.equal(resolveProfileSprites(source,profile,()=>{},'a'.repeat(64),stock),old);
  fs.rmSync(path.join(old,'note.txt'));
  const next=resolveProfileSprites(source,profile,()=>{},'a'.repeat(64),stock);
  assert.equal(next,path.join(profile,'sprites-rc5'));
  assert.equal(spriteFingerprint(old),stock);
  assert.equal(fs.readFileSync(path.join(next,'idle.png'),'utf8'),'new lift art');
  assert.equal(resolveProfileSprites(source,profile,()=>{},'a'.repeat(64)),old);
}));
