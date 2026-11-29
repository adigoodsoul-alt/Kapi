import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PNG} from 'pngjs';
import {buildMasterPreview} from '../tools/master-art.js';
import {auditArtwork} from '../tools/audit-rc3-art.js';

test('all final4 sheets decode, have hard opaque edges and fit every sampled preview layer',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-art-audit-'));
  try{
    const dir=buildMasterPreview(path.join(tmp,'sprites'),{final4:true});
    const result=auditArtwork(dir);
    assert.equal(result.animations,62);
    assert.equal(result.sheets,50);
    assert.equal(result.frames,254);
    assert.equal(result.previewSamples,37080);
    assert.deepEqual(result.manifestProblems,[]);
    assert.deepEqual(result.problems,[]);
    assert.deepEqual(result.clipping,[]);
    assert.equal(result.transitionEnds.length,4);
    assert.ok(result.transitionEnds.every(t=>t.equal));
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('art audit detects empty, partly transparent and edge-touching frames',()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kapi-art-bad-'));
  try{
    const sheet=new PNG({width:192,height:64});
    sheet.data[(20*192+64+20)*4+3]=128;
    sheet.data[(20*192+128)*4+3]=255;
    fs.writeFileSync(path.join(tmp,'idle.png'),PNG.sync.write(sheet));
    fs.writeFileSync(path.join(tmp,'manifest.json'),JSON.stringify({scale:2,animations:{idle:{frames:3,fps:3}}}));
    const result=auditArtwork(tmp);
    assert.equal(result.frames,3);
    assert.equal(result.problems.length,3);
    assert.match(result.problems[0],/area=0/);
    assert.match(result.problems[1],/partial=1/);
    assert.match(result.problems[2],/edge=1/);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
