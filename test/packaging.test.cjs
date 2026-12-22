'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {full,sha}=require('../scripts/assets.cjs');
test('build refuses in-tree assets and mismatched external JS',t=>{
 const root=path.resolve(__dirname,'..');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'external-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 assert.throws(()=>full(root,root,()=>{}),/outside/);
 fs.mkdirSync(path.join(tmp,'vendor'));
 const key='vendor/live2dcubismcore.min.js';
 fs.writeFileSync(path.join(tmp,key),'changed');
 fs.writeFileSync(path.join(tmp,'integrity.json'),JSON.stringify({[key]:sha('original')}));
 assert.throws(()=>full(root,tmp,()=>assert.fail()),/mismatched/);
});
test('no runtime model picker, external override or downloads',()=>{
 for(const f of ['main.js','renderer/pet.js','renderer/settings.js','preload.js']){
  const txt=fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
  assert.doesNotMatch(txt,/USER_MODELS_DIR|scanModels|remi:model|switchModel|--model=|onModel|modelPath/);
 }
});
