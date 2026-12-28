'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),{spawn,execFile}=require('node:child_process');
const {createInterface}=require('readline'),{Recent,HOUR}=require('./recent'),{caption}=require('./titles');
const googleFeed=require('./google-feed');
const {ReplyPreview,metadata}=require('./agy-summary');
const names={agy:'agy CLI',antigravity:'Antigravity',dsh:'DeepSeek Harness'};
const ids=Object.keys(names),valid=id=>typeof id==='string'&&/^(?:[a-z0-9_]{1,16}-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const day=t=>new Date(t).toDateString();
const files=async d=>{try{return await fs.promises.readdir(d,{withFileTypes:true})}catch{return []}};
const sql=(db,q)=>new Promise(resolve=>{
 if(!fs.existsSync(db))return resolve([]);
 if(process.platform==='win32'){
  let conn;
  try{
   const {DatabaseSync}=require('node:sqlite');
   conn=new DatabaseSync(db,{readOnly:true});
   resolve(conn.prepare(q).all());
  }catch{resolve([])}finally{conn?.close()}
  return;
 }
 execFile('/usr/bin/sqlite3',['-readonly','-json',db,q],{timeout:3200,maxBuffer:2097152},(err,out)=>{
   try{resolve(err?[]:JSON.parse(out))}catch{resolve([])}
 });
});
function tool(name=''){
 if(/compact|summari[sz]e|compress/i.test(name))return {state:'compacting'};
 return {state:'working',tool_name:/write|edit|replace|patch|shell|exec|run_command|bash|terminal|command|create|delete|move_file/i.test(name)?'Bash':'Read'};
}
function google(v){
 const t=v.type;
 if(t==='USER_INPUT')return {state:'thinking'};
 if(t==='ERROR_MESSAGE'||v.status==='ERROR'||v.status==='FAILED')return {state:'error'};
 if(t==='FINISH')return {state:'done'};
 if(t==='PLANNER_RESPONSE')return v.tool_calls?.length?tool(v.tool_calls[0].name):{state:'thinking'};
 if(/PERMISSION_REQUEST|WAITING_FOR_USER/.test(t))return {state:'waiting'};
 if(t==='CHECKPOINT'||t==='CONVERSATION_HISTORY')return {state:'compacting'};
 if(/READ|SEARCH|GREP|VIEW|FILE|COMMAND|EDIT|LIST|BROWSER|PATCH/.test(t))return tool(t);
}
function deep(v){
 const p=v.data||{};
 switch(v.type){
 case 'user/message':case 'turn/start':case 'step/start':case 'approval/decided':case 'tool/result':return {state:'thinking'};
 case 'tool/call':return tool(p.name);
 case 'approval/asked':return {state:'waiting'};
 case 'turn/end':{
   const kind=p.reason?.kind;
   return {state:kind==='completed'?'done':kind==='error'?'error':kind==='blocked'?'waiting':'idle'};
 }
 case 'context/compaction':case 'compaction/start':return {state:'compacting'};
 }
}
function tokens(v,dsh){
 const u=dsh?v.data?.usage:v;
 if(dsh&&v.type!=='assistant/message'||!dsh&&v.type!=='PLANNER_RESPONSE'||!u)return null;
 const ok=n=>Number.isSafeInteger(n)&&n>=0;
 if(dsh&&ok(u.totalTokens))return u.totalTokens;
 const x=dsh?u.inputTokens:u.input_tokens,y=dsh?u.outputTokens:u.output_tokens;
 return ok(x)&&ok(y)?x+y:null;
}
async function* logs(root,key){
 if(key==='dsh'){
  for(const project of await files(root)){
   if(!project.isDirectory())continue;
   const dir=path.join(root,project.name);
   for(const thread of await files(dir)){
    if(!thread.isDirectory()||!valid(thread.name))continue;
    const folder=path.join(dir,thread.name);
    for(const name of ['session.v4.jsonl.zstd','session.v4.jsonl']){
     const file=path.join(folder,name);
     if(fs.existsSync(file)){yield {file,id:thread.name};break}
    }
   }
  }
 }else{
  for(const entry of await files(path.join(root,'brain'))){
   if(entry.isDirectory()&&valid(entry.name))yield {id:entry.name,file:path.join(root,'brain',entry.name,'.system_generated/logs/transcript.jsonl')};
  }
 }
}
const decoder=()=>process.platform==='win32'?String(process.env.PATH||'').split(';').filter(path.isAbsolute).map(d=>path.join(d,'zstd.exe')).find(f=>fs.existsSync(f)):['/opt/homebrew/bin/zstd','/usr/local/bin/zstd','/usr/bin/zstd'].find(f=>fs.existsSync(f));
async function parse(file,id,key,now=Date.now(),session={}){
 const compressed=file.endsWith('.zstd'),dsh=key==='dsh';
 let stream,child,done,timer;
 if(compressed){
  const cmd=decoder();if(!cmd)throw Error('zstd');
  child=spawn(cmd,['-q','-d','-c','--',file],{stdio:['ignore','pipe','ignore']});
  done=new Promise(resolve=>{child.once('error',()=>resolve(false));child.once('close',code=>resolve(code===0))});
  timer=setTimeout(()=>child.kill(),12000);stream=child.stdout;
 }else stream=fs.createReadStream(file,{flags:fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)});
 session.stream=stream;
 const info={id,at:0,seq:-1,title:'',cwd:'',tokens:0,usage:new Map(),hasUsage:false,seen:new Set()};
 let header=!dsh,lineNumber=0;
 try{
  for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
   lineNumber++;if(session.stopped)break;
   if(line.length>8388608)continue;
   // Do not join messages or keep tool arguments, prompts, responses or credentials.
   if(dsh&&!/^\s*\{\s*"type"\s*:\s*"(?:session|session\/title|step\/start|turn\/(?:start|end)|user\/message|assistant\/message|approval\/(?:asked|decided)|tool\/(?:call|result)|context\/compaction|compaction\/start)"/.test(line))continue;
   let row;try{row=key==='agy'?metadata(line):JSON.parse(line)}catch{continue}
   if(dsh&&row.type==='session'){
    if(row.id!==id||row.version!==4||row.delegationDepth>0||row.parentSessionId)return null;
    header=true;info.cwd=row.cwd;continue
   }
   if(!header)continue;
   if(dsh&&row.type==='session/title'){info.title=row.data?.source?.kind==="fallback"?"":caption(row.data?.title);continue}
   const at=dsh?Number(row.time):Date.parse(row.created_at);
   const seq=dsh?row.seq:row.step_index;
   if(!Number.isFinite(at)||at>now+60000||!Number.isSafeInteger(seq)||seq<0)continue;
   if(!dsh){
    const n=tokens(row,false),event=google(row);
    const fraction=String(row.created_at).match(/\.(\d{4,9})/)?.[1].slice(3).padEnd(6,'0')||'000000';
    const key=[seq,at,fraction,row.type,row.input_tokens,row.output_tokens].join('/');
    if(n!==null&&day(at)===day(now)&&!info.usage.has(key)){
     info.usage.set(key,{n,seq,at});info.tokens+=n;info.hasUsage=true;
    }
    if(row.type==='USER_INPUT'&&at>=(info.turn||0)){info.turn=at;info.turnSeq=seq}
    if(event&&(!info.event||at>info.eventAt||at===info.eventAt&&seq>=info.seq)){
     info.event=event;info.seq=seq;info.eventAt=at;info.line=lineNumber;
     info.final=row.type==='PLANNER_RESPONSE'&&row.status==='DONE'&&!(row.tool_calls?.length);
     if(info.final)info.answer={at,seq,line:lineNumber,turn:info.turn,turnSeq:info.turnSeq};
     else if(row.type!=='FINISH')info.answer=null;
    }
    info.at=Math.max(info.at,at);
    continue;
   }
   if(info.seen.has(seq))continue;
   info.seen.add(seq);
   const n=tokens(row,dsh);
   if(n!==null&&day(at)===day(now)&&(!session.claim||session.claim(id,seq,at,n))){info.tokens+=n;info.hasUsage=true}
   const event=deep(row);
   if(event&&seq>=info.seq){info.event=event;info.seq=seq;info.eventAt=at}
   info.at=Math.max(info.at,at);
  }
  if(done&&!await done)throw Error('zstd');
  delete info.seen;return header&&info.at?info:null;
 }finally{clearTimeout(timer);stream.destroy();if(child&&child.exitCode===null)child.kill();session.stream=null}
}
async function summaries(home,root,batch){
 const db=path.join(root,'conversation_summaries.db');
 const result=new Map();
 if(!googleFeed.safe(home,db))return result;
 const columns=await sql(db,'PRAGMA table_info(conversation_summaries)');
 const idle=columns.some(c=>c.name==='not_fully_idle')?'not_fully_idle':'0';
 const quoted=batch.filter(valid).map(k=>"'"+k+"'").join(',');
 const rows=await sql(db,"select conversation_id as id,title,status,last_modified_time as modified,nesting_depth as depth,parent_conversation_id as parent,"+idle+" as busy from conversation_summaries where conversation_id in ("+quoted+")");
 for(const row of rows)result.set(row.id,{title:caption(row.title),nested:!!(row.depth>0||row.parent),status:row.status,busy:!!row.busy,modified:Date.parse(row.modified)});
 return result;
}
async function meta(home,root,key,keys){
 const result=new Map(),lookup=keys.filter(valid);
 while(lookup.length){
  const batch=lookup.splice(0,100),quoted=batch.map(k=>"'"+k+"'").join(',');
  if(key!=='dsh')for(const [id,m]of await summaries(home,root,batch))result.set(id,m);
  if(key==='antigravity')continue;
  const agent=key==='agy'?'antigravity':'dsh';
  const db=path.join(home,'Library/Application Support/Orca/agent-session-domain.db');
  if(!googleFeed.safe(home,db))continue;
  // json_each exposes its own id column. GROUP BY id would merge unrelated handles.
  const native="lower(json_extract(h.value,'$.handle.nativeId'))";
  const rows=await sql(db,`select ${native} as native_key,max(json_extract(r.record_json,'$.conversationName')) as title,count(distinct r.session_id) as count from agent_session_records r,json_each(r.record_json,'$.providerHandleChain') h where json_extract(r.record_json,'$.provider')='${agent}' and json_extract(h.value,'$.handle.agent')='${agent}' and json_extract(h.value,'$.handle.transport')='acp' and ${native} in (${quoted.toLowerCase()}) group by ${native}`);
  for(const row of rows)result.set(row.native_key,{...result.get(row.native_key),orca:true,unique:row.count===1,alias:row.count===1?caption(row.title):''});
 }
 return result;
}
async function acpActivity(home,key,now){
 if(key==='antigravity')return [];
 const agent=key==='agy'?'antigravity':'dsh';
 const db=path.join(home,'Library/Application Support/Orca/agent-session-domain.db');
 if(!googleFeed.safe(home,db))return [];
 // Only provider identities and turn lifecycle metadata. Do not select messages or configuration.
 return sql(db,`SELECT json_extract(record_json,'$.providerHandleChain[#-1].handle.nativeId') AS id,
 json_extract(record_json,'$.lastTurn.at') AS at,json_extract(record_json,'$.lastTurn.state') AS state,
 json_extract(record_json,'$.lastTurn.outcome') AS outcome
 FROM agent_session_records WHERE json_extract(record_json,'$.provider')='${agent}'
 AND json_extract(record_json,'$.providerHandleChain[#-1].handle.agent')='${agent}'
 AND json_extract(record_json,'$.providerHandleChain[#-1].handle.transport')='acp'
 AND json_extract(record_json,'$.lastTurn.at')>${Math.floor(now-HOUR)}`);
}
class Feed{
 constructor(key,core,notify,options={}){
  if(!ids.includes(key))throw Error('source');
  this.key=key;this.core=core;this.notify=notify;this.home=options.home||os.homedir();
  this.root=key==='dsh'?path.join(options.dshHome||process.env.DSH_HOME||path.join(this.home,'.dsh'),'sessions'):path.join(this.home,'.gemini',key==='agy'?'antigravity-cli':'antigravity');
  this.signals=options.signals;this.cache=new Map();this.recent=new Recent(key,notify);
  this.live=new Map();this.pending=new Map();this.meta=new Map();this.stopped=false;
  this.ledger=new Map();this.sources=new Map();this.delivered=new Map();
  this.acp=new Map();this.started=Date.now();
  if(key==='agy')this.preview=new ReplyPreview(this,options.canShow||(()=>false));
  this.state='正在读取本机记录';this.lastMeta=0;
 }
 start(){this.scan();this.timer=setInterval(()=>this.scan(),2500);this.timer.unref?.()}
 stop(){
  this.stopped=true;this.preview?.clear();clearInterval(this.timer);clearTimeout(this.leaseTimer);this.stream?.destroy();
  this.recent.close();this.core.selectedId=null;this.core.sessions.clear();this.core.poke();
  this.ledger.clear();this.sources.clear();this.delivered.clear();this.acp.clear();this.cache.clear();this.live.clear();this.pending.clear();
 }
 pick(id){
  if(this.stopped||id&&!this.recent.list().some(r=>r.id===id))return;
  this.preview?.clear();this.core.select(id);this.notify()
 }
 menu(){
  return {label:names[this.key]+' · 监听会话',submenu:this.recent.menu(this.core,id=>this.pick(id),()=>this.scan(true))};
 }
 note(id,at,cwd,title){
  const md=this.meta.get(id)||{};
  if(md.nested)return;
  this.recent.note(id,cwd,{},at);
  const r=this.recent.rows.get(id);if(!r)return;
  r.origin=md.orca?'Orca':names[this.key];
  r.title=md.alias||md.title||title||r.title;
 }
 push(id,event,cwd,newAgyTurn=false){
  if(this.stopped||!event||this.meta.get(id)?.nested)return;
  this.onActivity?.();
  const terminal={provider:this.key,sessionId:id,kind:this.meta.get(id)?.orca?'orca':this.key};
  // Never forward untrusted optional fields from the Google signal spool.
  if(this.key==='agy')event={state:event.state,tool_name:event.tool_name==='Bash'?'Bash':'Read',newAgyTurn};
  this.core.handleEvent({...event,session_id:id,cwd,terminal});
 }
 signal(v){
  if(this.stopped||v.source!==this.key||!valid(v.id)||v.time<this.started||v.time>Date.now()+3000)return;
  const old=this.live.get(v.id);if(old&&old.time>=v.time)return;
  this.live.set(v.id,v);
  if(this.key==='dsh'){this.note(v.id,v.time,v.cwd);this.push(v.id,v.event,v.cwd)}
 }
 async scan(force=false){
  if(this.stopped||this.busy)return;
  this.busy=true;
  try{
   const now=Date.now(),midnight=new Date(now).setHours(0,0,0,0);
   let changed=false,errors=0;
   if(this.signals)await this.signals(this);
   if(this.key!=='dsh')return await googleFeed.scan(this,force,{files,parse,meta,acpActivity,summaries});
   if(!decoder())errors++;
   if(this.stopped)return;
   for await(const {file,id} of logs(this.root,this.key)){
    if(this.stopped)return;
    const stat=await fs.promises.lstat(file).catch(()=>null);
    if(!stat?.isFile()||stat.mtimeMs<Math.min(midnight,now-HOUR))continue;
    const sig=stat.mtimeMs+'-'+stat.size;
    const old=this.cache.get(id);
    if(old?.sig===sig&&old.day===day(now))continue;
    let v;
    try{v=await parse(file,id,this.key,now,this)}catch{errors++;continue}
    if(!v||this.stopped)continue;
    v.sig=sig;v.day=day(now);
    if(!old||old.at<=v.at)this.cache.set(id,v);else continue;
    changed=true;
    if(v.eventAt>=this.started&&v.seq>(old?.seq??-1))this.pending.set(id,v);
   }
   if(this.stopped)return;
   if(force||!this.lastAcp||now-this.lastAcp>9500){
    const rows=await acpActivity(this.home,this.key,now);if(this.stopped)return;
    this.lastAcp=now;
    for(const row of rows){
      if(!valid(row.id)||!Number.isFinite(row.at)||row.at>now+60000)continue;
      const old=this.acp.get(row.id);
      if(old&&old.at>=row.at)continue;
      this.acp.set(row.id,row);changed=true;
      if(row.at<this.started||this.pending.has(row.id)||this.live.has(row.id)||this.cache.get(row.id)?.eventAt>=row.at-3000)continue;
      const state=row.state==='settled'?({success:'done',failure:'error',interruption:'idle'})[row.outcome]:row.state==='running'?'thinking':null;
      if(state)this.pending.set(row.id,{id:row.id,event:{state},eventAt:row.at});
    }
   }
   const all=new Set([...this.cache.keys(),...this.live.keys(),...this.acp.keys()]);
   if(force||now-this.lastMeta>=30000||[...all].some(id=>!this.meta.has(id))){
    const map=await meta(this.home,this.root,this.key,[...all]);if(this.stopped)return;
    this.meta=new Map([...all].map(id=>[id,map.get(id)||{}]));this.lastMeta=now;changed=true;
   }
   let n=0,used=false;
   for(const [id,v] of this.cache){
    const md=this.meta.get(id)||{};
    if(md.nested)continue;
    if(v.day===day(now)&&v.hasUsage){used=true;n+=v.tokens}
    if(now-v.at<HOUR)this.note(id,v.at,v.cwd,v.title);
    else if(v.day!==day(now))this.cache.delete(id);
   }
   for(const [id,v]of this.acp){
    if(now-v.at>=HOUR){this.acp.delete(id);continue}
    this.note(id,v.at);
   }
   for(const [id,v]of this.live){
    if(now-v.time>=HOUR){this.live.delete(id);continue}
    this.note(id,v.time,v.cwd);
   }
   for(const v of [...this.pending.values()].sort((a,b)=>a.eventAt-b.eventAt)){
    const live=this.live.get(v.id);
    if(live&&(v.eventAt<=live.time+4000||live.event.state==='done'&&v.event.state==='done'&&v.eventAt-live.time<20000))continue;
    this.push(v.id,v.event,v.cwd);
   }
   this.pending.clear();
   const state=errors?'有记录暂时无法读取':this.recent.list().length?'已接入 · 最近一小时 '+this.recent.list().length+' 个会话':!fs.existsSync(this.root)?'尚无本机记录目录':'已接入 · 最近一小时暂无活动';
   this.error=errors?state:null;
   const usage=used?n:null;
   if(changed||state!==this.state||usage!==this.usage){this.state=state;this.usage=usage;this.notify()}
  }catch{if(!this.stopped){this.error=this.state='读取失败，可停止后重试';this.notify()}}
  finally{this.busy=false}
 }
}
module.exports={acpActivity,names,ids,valid,logs,parse,meta,Feed,tool,google,deep,tokens,decoder};
