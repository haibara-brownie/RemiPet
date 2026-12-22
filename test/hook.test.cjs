'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {ClaudeSetup}=require('../backend/claude-setup');
const {Bridge,group}=require('../backend/google-bridge');
const {nodes}=require('../backend/hook-status');
if(!nodes.includes(process.execPath))nodes.push(process.execPath);
const put=(file,obj)=>fs.writeFileSync(file,JSON.stringify(obj));
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'RemiPet fixture ')),data=path.join(home,'data');
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 return {home,data,claude:new ClaudeSetup(data,home),google:new Bridge(data,home)};
}
for(const key of ['claude','google']){
 test(key+' read-only detection, safe idempotent changes and recovery',t=>{
  const ctx=fixture(t),setup=ctx[key],file=setup.cfg||setup.file;
  const status=code=>assert.equal(setup.status().code,code);
  status('none');assert(!fs.existsSync(file));
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const keep={unrelated:true};put(file,keep);
  setup.change(true);status('owned');
  const raw=fs.readFileSync(file,'utf8');
  setup.change(true);assert.equal(fs.readFileSync(file,'utf8'),raw);
  const checks=[
   ['disabled',c=>{c.disableAllHooks=true}],
   ['partial',c=>{delete (c.hooks||c[group]).Stop}],
   ['conflict',c=>{const list=(c.hooks||c[group]).Stop;list.push(list[0])}]
  ];
  for(const [code,mutate]of checks){
   const cfg=JSON.parse(raw);mutate(cfg);put(file,cfg);status(code);
   assert.throws(()=>setup.change(true));assert.throws(()=>setup.change(false));
   assert.deepEqual(JSON.parse(fs.readFileSync(file)),cfg);
  }
  fs.writeFileSync(file,'{');status('unknown');assert.throws(()=>setup.change(false));
  fs.writeFileSync(file,raw);
  const script=setup.fileJS||path.join(setup.root,'hook/remi-hook.js');
  const original=fs.readFileSync(script);
  fs.unlinkSync(script);status('partial');fs.writeFileSync(script,'changed');status('conflict');
  assert.throws(()=>setup.change(false));fs.writeFileSync(script,original);status('owned');
  setup.change(false);setup.change(false);status('none');assert.deepEqual(JSON.parse(fs.readFileSync(file)),keep);
 });
}
test('complete legacy adapter is reusable, not removable by another profile',t=>{
 const {claude,home}=fixture(t);
 claude.change(true);
 const other=new ClaudeSetup(path.join(home,'other'),home);
 assert.equal(other.status().code,'legacy');
 assert.throws(()=>other.change(false));assert.throws(()=>other.change(true));
 const c=JSON.parse(fs.readFileSync(claude.cfg));
 c.hooks.PermissionRequest[0].hooks[0].url='http://127.0.0.1:41561/permission';
 put(claude.cfg,c);assert.equal(claude.status().code,'conflict');
});
test('migrated empty matchers are owned, non-empty matchers are protected',t=>{
 const {claude}=fixture(t);
 claude.change(true);
 const settings=JSON.parse(fs.readFileSync(claude.cfg));
 for(const rows of Object.values(settings.hooks))rows[0].matcher='';
 put(claude.cfg,settings);
 assert.equal(claude.status().code,'owned');
 settings.hooks.Stop[0].matcher='specific';
 put(claude.cfg,settings);assert.throws(()=>claude.change(false));
 settings.hooks.Stop[0].matcher='';
 put(claude.cfg,settings);claude.change(false);
 assert.equal(claude.status().code,'none');
});
