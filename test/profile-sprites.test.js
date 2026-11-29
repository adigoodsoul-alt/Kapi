import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolveProfileSprites} from '../src/render/profile-sprites.js';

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
