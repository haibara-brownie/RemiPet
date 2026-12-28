'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');

test('two Claude rechecks, tampering, disable, partial, retry and port contention',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'remi-guard-'));
 t.mock.method(os,'homedir',()=>home);
 const data=path.join(home,'profile');
 const {Work}=require('../backend/work');
 const {ClaudeSetup}=require('../backend/claude-setup');
 const {nodes}=require('../backend/hook-status');
 nodes.unshift(process.execPath);
 const probe=net.createServer();
 await new Promise(ok=>probe.listen(0,'127.0.0.1',ok));
 const port=probe.address().port,setup=new ClaudeSetup(data,home,port);
 const work=new Work({data,rt:{claude:{core:{global:()=>({state:'idle'})}}},
   permissions:{cleanup(){}},reset(){},notify(){}});
 work.port=port;
 t.after(()=>{
  work.disconnect('claude');
  if(probe.listening)probe.close();
  fs.rmSync(home,{recursive:true,force:true});
 });
 setup.change(true);
 const config=fs.readFileSync(setup.cfg),script=path.join(setup.root,'hook/remi-hook.js'),bytes=fs.readFileSync(script);
 const interval=global.setInterval;
 let tick;
 t.mock.method(global,'setInterval',(fn,ms,...args)=>{
  if(ms===2000)tick=fn;
  return interval(fn,ms,...args);
 });
 const cycle=()=>{for(let n=0;n<15;n++)tick()};
 const start=async()=>{await work.connect('claude');assert(work.enabled('claude'),work.errors.claude)};
 await work.connect('claude');
 assert.match(work.errors.claude,/端口已占用/);
 await new Promise(ok=>probe.close(ok));
 await start();
 for(let n=0;n<2;n++){
  cycle();
  assert(work.server?.listening,work.errors.claude);
  assert(work.meter&&work.recent.claude);
 }
 for(const [expected,change] of [
  ['disabled',c=>{c.disableAllHooks=true}],
  ['partial',c=>{delete c.hooks.Stop}],
  ['conflict',c=>{c.hooks.Stop.push(c.hooks.Stop[0])}],
  ['conflict',()=>fs.appendFileSync(script,'// changed')]
 ]){
  const c=JSON.parse(config);
  change(c);fs.writeFileSync(setup.cfg,JSON.stringify(c));
  assert.equal(setup.status().code,expected);
  cycle();
  assert.equal(work.enabled('claude'),false);
  assert(!work.meter&&!work.server&&!work.recent.claude);
  assert.match(work.errors.claude,/Hook/);
  fs.writeFileSync(setup.cfg,config);fs.writeFileSync(script,bytes);
  await start();
 }
 work.disconnect('claude');
 assert(!work.server&&!work.guard&&!work.meter);
});
