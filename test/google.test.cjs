'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {Feed}=require('../backend/clients');
const {project}=require('../backend/google-signal');
const sid='10000000-1234-4567-8888-123456789abc';
const other='20000000-1234-4567-8888-123456789abc';
const scope='ab'.repeat(16);
const text=rows=>rows.map(x=>JSON.stringify(x)+'\n').join('');
const iso=t=>new Date(t).toISOString();
const entry=(type,step_index,t,more={})=>({type,step_index,created_at:iso(t),status:'DONE',...more});
const response=(i,t,n,tool)=>entry('PLANNER_RESPONSE',i,t,{input_tokens:n,output_tokens:2,tool_calls:tool?[{name:tool}]:[]});
function setup(t,key='agy'){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'remipet-google-'));
 const root=path.join(home,'Library/Application Support/Orca');
 const scoped=path.join(root,'agy-sessions',scope);
 const events=[],feed=new Feed(key,{sessions:new Map(),poke(){},handleEvent:e=>events.push(e)},()=>{},{home});
 const now=Date.now();
 const sql=(file,query,...values)=>{
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const db=new DatabaseSync(file);
  try{db.prepare(query).run(...values)}finally{db.close()}
 };
 const db=path.join(root,'agent-session-domain.db');
 sql(db,'CREATE TABLE agent_session_records(session_id TEXT PRIMARY KEY,record_json TEXT)');
 function acp(at,state='running',outcome=null,id=sid,session=other){
  const r={provider:'antigravity',conversationName:'Session title',lastTurn:{at,state,outcome},
   providerHandleChain:[{handle:{agent:'antigravity',transport:'acp',nativeId:id}}]};
  sql(db,'INSERT OR REPLACE INTO agent_session_records VALUES(?,?)',session,JSON.stringify(r));
 }
 function summary(at,busy=0,dir=feed.root){
  const db=path.join(dir,'conversation_summaries.db');
  sql(db,'CREATE TABLE IF NOT EXISTS conversation_summaries(conversation_id TEXT PRIMARY KEY,title,status,last_modified_time,nesting_depth,parent_conversation_id,not_fully_idle)');
  sql(db,'INSERT OR REPLACE INTO conversation_summaries VALUES(?,?,?,?,0,NULL,?)',sid,'Native title','CASCADE_RUN_STATUS_IDLE',iso(at),busy);
 }
 function write(rows,dir=feed.root,id=sid){
  const f=path.join(dir,'brain',id,'.system_generated/logs/transcript.jsonl');
  fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text(rows));return f;
 }
 t.after(()=>{feed.stop();fs.rmSync(home,{recursive:true,force:true})});
 return {home,now,feed,events,scoped,write,acp,summary,scan:()=>feed.scan(true)};
}
test('scoped log requires a unique mapped ACP native ID and merges mirrored usage',async t=>{
 const {home,now,events,feed,scoped,acp,write,scan}=setup(t);
 const rows=[entry('USER_INPUT',0,now),response(1,now+10,10,'read_file')];
 const file=write(rows,scoped);
 await scan();assert.equal(feed.usage,null);assert.equal(events.length,0);
 acp(now);await scan();
 assert.equal(events.at(-1).tool_name,'Read');assert.equal(feed.usage,12);
 write([...rows,response(2,now+20,20,'run_command')]);await scan();
 assert.equal(events.at(-1).tool_name,'Bash');assert.equal(feed.usage,34);
 assert.equal(feed.recent.list().length,1);
 assert.equal(feed.recent.rows.get(sid).title,'Session title');
 const signal=project({conversationId:sid,transcriptPath:file,hookEventName:'Stop'},home);
 assert.equal(signal.scope,scope);
 feed.signal({...signal,time:now+32});await scan();await scan();
 assert.deepEqual(events.map(e=>e.state),['working','working','done']);
 assert(!project({conversationId:sid,transcriptPath:file.replace(path.sep+'brain'+path.sep,path.sep+'..'+path.sep+'brain'+path.sep),hookEventName:'Stop'},home));
});
test('unmapped, ambiguous, traversing and linked sources are ignored',async t=>{
 const {now,events,feed,scoped,acp,write,scan}=setup(t);
 acp(now);acp(now,'running',null,sid,sid);
 write([response(1,now,100)],scoped);
 write([response(1,now,100)],scoped,other);
 await scan();assert.equal(feed.usage,null);assert.equal(events.length,0);
 if(process.platform!=='win32'){
  const real=write([response(2,now,42)],path.join(feed.home,'outside'));
  fs.mkdirSync(feed.root,{recursive:true});fs.symlinkSync(path.dirname(path.dirname(path.dirname(path.dirname(real)))),path.join(feed.root,'brain'));
  await scan();assert.equal(feed.usage,null);
 }
});
test('reused indices, duplicate rows, scan repetition, late rows and file rotation',async t=>{
 const {now,events,feed,write,scan}=setup(t,'antigravity');
 const rows=[entry('ERROR_MESSAGE',0,now),response(0,now+10,4),response(0,now+11,6,'read_file')];
 write([...rows,...rows]);await scan();await scan();
 assert.equal(feed.usage,14);assert.equal(events.length,1);
 write([response(0,now+12,8,'run_command'),entry('ERROR_MESSAGE',50,now-99)]);
 await scan();assert.equal(feed.usage,24);assert.equal(events.at(-1).tool_name,'Bash');
});
test('only a tool-free terminal planner with a fresh idle summary implies done',async t=>{
 const {now,events,write,summary,scan}=setup(t);
 const rows=[entry('USER_INPUT',0,now),response(1,now+1,7,'run_command')];
 write(rows);summary(now+2);await scan();assert.equal(events.at(-1).state,'working');
 rows.push(response(2,now+5,3));write(rows);await scan();assert.equal(events.at(-1).state,'thinking');
 summary(now+6,1);await scan();assert.equal(events.at(-1).state,'thinking');
 summary(now+7);await scan();assert.equal(events.at(-1).state,'done');
 summary(now+8);await scan();assert.equal(events.filter(e=>e.state==='done').length,1);
});
test('ACP success outranks a simultaneous log, old terminal cannot finish next turn',async t=>{
 const {now,feed,events,acp,write,scan}=setup(t);
 const rows=[entry('USER_INPUT',0,now),response(1,now+20,25)];
 write(rows);acp(now+18,'settled','success');await scan();
 assert.equal(events.at(-1).state,'done');
 rows.push(entry('USER_INPUT',0,now+100));write(rows);await scan();
 assert.equal(events.at(-1).state,'thinking');
 feed.signal({id:sid,source:'agy',event:{state:'done'},time:now+75});
 acp(now+80,'settled','failure');await scan();assert.equal(events.at(-1).state,'thinking');
 acp(now+101,'settled','failure');await scan();assert.equal(events.at(-1).state,'error');
 assert.equal(feed.usage,27);
});
test('history loads without replay; a live tool can still follow an old completed turn',async t=>{
 const {now,feed,events,write,summary,scan}=setup(t);
 write([response(0,now-1500,4)]);summary(now-1000);await scan();
 assert(!events.length);assert.equal(feed.recent.list().length,1);
 write([response(0,now+10,4,'run_command')]);await scan();assert.equal(events.at(-1).tool_name,'Bash');
});
test('settlement arriving after a later-stamped response still closes the current turn',async t=>{
 const {now,events,acp,write,scan}=setup(t);
 write([entry('USER_INPUT',0,now),response(1,now+40,15)]);
 acp(now,'running');await scan();assert.equal(events.at(-1).state,'thinking');
 acp(now+35,'settled','success');await scan();assert.equal(events.at(-1).state,'done');
 await scan();assert.equal(events.length,2);
});
test('a pre-invocation signal and a later idle summary cannot revive an old turn',async t=>{
 const {now,feed,events,write,summary,scan}=setup(t);
 write([entry('USER_INPUT',0,now),response(1,now+5,5)]);
 summary(now+10);await scan();
 feed.signal({source:'agy',id:sid,time:now+40,begin:true,event:{state:'thinking'}});
 summary(now+50);await scan();assert.deepEqual(events.map(e=>e.state),['done','thinking']);
 feed.signal({source:'agy',id:sid,time:now+60,event:{state:'done'}});
 await scan();assert.equal(events.at(-1).state,'done');
});
test('distinct ACP handles at the same JSON index, open state and opt-in excerpt',async t=>{
 const {feed,scoped,acp,write,scan}=setup(t);
 const {Core}=require('../backend/core');
 const core=new Core('agy');
 t.after(()=>{feed.stop();core.dispose()});
 feed.core=core;
 feed.preview.canShow=()=>true;
 assert.equal(feed.preview.enabled,false);
 const now=Date.now();
 const old=now-3900000;
 acp(old,'settled','success',other,sid);
 write([response(1,old,7)],scoped,other);
 acp(now,'open');
 await scan();
 assert.equal(core.sessions.size,0);
 assert.equal(feed.recent.list().length,0);
 feed.preview.set(true);
 const start=Date.now()+10;
 const rows=[entry('USER_INPUT',0,start),response(1,start+1,10,'read_file')];
 write(rows,scoped);await scan();
 assert.equal(core.global().animation,'read');
 assert.equal(feed.recent.rows.get(sid).title,'Session title');
 assert.equal(feed.recent.list().length,1);
 write([...rows,{...response(2,start+2,20),content:'本轮已完成。下一句。',thinking:'ignored'}],scoped);
 acp(start+3,'settled','success');await scan();await scan();
 const g=core.global();feed.preview.display(g);
 assert.equal(g.animation,'done');
 assert.match(g.bubble,/摘要：本轮已完成。$/);
 const day=d=>new Date(d).toDateString();
 assert.equal(feed.usage,(day(start)===day(Date.now())?34:0)+(day(old)===day(Date.now())?9:0));
 feed.preview.set(false);
 assert.equal(feed.preview.pending,null);
});
