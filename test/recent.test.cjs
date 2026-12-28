'use strict';
// Metadata-only fixtures, no account, production log, runtime socket or foreground access.
const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict'),vm=require('node:vm');
const sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'remi-selection-'));
process.on('exit',()=>fs.rmSync(sandbox,{recursive:true,force:true}));
process.env.HOME=process.env.USERPROFILE=sandbox;
process.env.REMI_CODEX_DIR=path.join(sandbox,'sessions');
const dir=path.join(process.env.REMI_CODEX_DIR,'2025','03','13');fs.mkdirSync(dir,{recursive:true});
const now=Date.now();Date.now=()=>now;
const ids=[0,1,2,3,4,5,6,7].map(i=>'1200000'+i+'-abcd-4ef0-8901-123456780000');
const rows=rows=>rows.map(x=>JSON.stringify(x)+'\n').join('');
const ts=delta=>new Date(now-delta).toISOString();
for(const [i,age,origin,source] of [[0,10000,'Codex Desktop','vscode'],[1,15000,'codex-tui','cli'],[2,3599999,'orca_desktop','vscode'],[3,3600000,'codex-tui','cli'],[4,3600001,'codex-tui','cli'],[5,500,'other',{subagent:'child'}],[6,100,'orca_desktop','vscode']]){
 const id=ids[i],file=path.join(dir,'rollout-check-'+id+'.jsonl');
 fs.writeFileSync(file,rows([{type:'session_meta',payload:{originator:origin,id,source,cwd:'/private/same'}},{timestamp:ts(age),type:'event_msg',payload:{type:i===6?'session_closed':'token_count',info:{total_token_usage:{total_tokens:3007}}}}]));
 fs.utimesSync(file,now/1000,now/1000);
}
for(const pkg of ['.']){
 const base=path.join(__dirname,'..',pkg);
 const {Recent,HOUR}=require(base+'/backend/recent'),{CodexWatcher}=require(base+'/backend/codex-watch'),{Core}=require(base+'/backend/core');
 const c=new Core('codex'),w=new CodexWatcher(c),r=w.recent=new Recent('codex',()=>{});
 w.rescan(true);w.tailAll();assert.equal(c.sessions.size,0);assert.equal(w.todayTokens(),0);
 assert.deepEqual(r.list().map(x=>x.origin),['桌面','CLI','Orca']);
 r.note(ids[0],'/private/same',{},now-50);
 assert.equal(r.list().length,3);
 const labels=r.menu(c,()=>{},()=>{}).map(x=>x.label).filter(x=>x?.includes(' · same · '));
 assert.equal(labels.length,3);assert.equal(new Set(labels).size,3);
 assert(!labels.some(x=>x.includes('/private/')||ids.some(id=>x.includes(id))));
 c.select(ids[2]);assert.equal(r.list(now+1).length,2);
 c.handleEvent({state:'working',session_id:ids[2],tool_name:'Bash'});
 c.handleEvent({state:'error',session_id:ids[0]});
 assert.equal(c.global().animation,'write');Date.now=()=>now+HOUR;c.tick();assert.equal(c.global().animation,'sleep');assert.equal(c.selectedId,ids[2]);assert(r.menu(c,null,null).some(x=>x.checked&&x.enabled===false));
 Date.now=()=>now;c.dispose();
 const h=new Recent('claude',()=>{}),file=path.join(sandbox,'sample.jsonl');
 fs.writeFileSync(file,rows([{type:'user',cwd:'/private/same',sessionId:ids[0],timestamp:ts(400),entrypoint:'cli',message:'private-text'},{type:'assistant',sessionId:ids[1],timestamp:ts(200),isSidechain:true}]));
 h.history(file,fs.statSync(file));assert.equal(h.list()[0].origin,'CLI');
 h.note(ids[0],null,{bundle_id:'com.stablyai.orca'});h.note(ids[3],'/fixture/sk-'+'testkey',{bundle_id:'com.anthropic.claudefordesktop'});
 assert.equal(h.list()[0].origin,'Orca');assert.equal(h.list()[1].origin,'桌面');
 assert(!JSON.stringify(h.list()).match(/private-text|testkey/));
 h.note(ids[0],null,{},now,true);assert.equal(h.list().length,1);
 const js=fs.readFileSync(base+'/renderer/jelly.js','utf8');
 const Drag=vm.runInNewContext(js+'\nDragTrail');
 const peaks=[];
 for(const hz of [30,60,120,144,240]){
  const d=new Drag();d.start(0,0,2);
  for(let i=1;i<=hz;i++)d.move(i/hz,1200/hz,0);
  d.tick(1);peaks.push(d.x.x);
  let a=[0,2,0,0,0,-2,0,-3];d.warp(a,'-');assert.equal(a[0],0);assert.equal(a[1],2);
  assert(a[6]<a[4]&&a[4]<a[2]&&a[2]<0);
  d.release(1);d.tick(1.25);assert(d.x.x<0);d.tick(3.1);assert(!d.active);
  d.start(4,0,2);for(let i=1;i<=hz;i++)d.move(4+i/hz,65/hz,0);
  assert.equal(d.x.x,0);
 }
 assert(Math.max(...peaks)-Math.min(...peaks)<.01);
 console.log(pkg,'PASS 60m boundary, duplicates, privacy, end, no replay, no charges, providers, grip, return, 30-240 Hz',peaks.map(x=>x.toFixed(4)));
}

require('node:test')('Codex fallback waiting cannot mask another active turn, real requests retain priority',t=>{
 const assert=require('node:assert/strict');
 const {Core}=require('../backend/core');
 const {CodexWatcher}=require('../backend/codex-watch');
 const core=new Core('codex'),watcher=new CodexWatcher(core);
 t.after(()=>{watcher.stop();core.dispose()});
 const a={sid:'first'},b={sid:'second'};
 t.mock.timers.enable({apis:['setTimeout']});
 watcher.send(a,{state:'done'});
 t.mock.timers.tick(11000);
 assert.equal(core.global().state,'waiting');
 for(const state of ['thinking','working','done']){
  watcher.send(b,{state});
  assert.equal(core.global().state,state);
 }
 core.select(a.sid);
 assert.equal(core.global().state,'waiting');
 core.select(null);
 watcher.send(a,{state:'waiting',message:'permission'});
 watcher.send(b,{state:'working'});
 assert.equal(core.global().state,'waiting');
 assert.equal(core.global().terminal.sessionId,a.sid);
});
