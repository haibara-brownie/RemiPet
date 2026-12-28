'use strict';
// Google logs are snapshots. The same conversation can have a CLI file, an
// Orca-scoped copy and independent lifecycle signals, all arriving out of order.
const fs=require('fs'),path=require('path');
const hour=3600000;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const scopeName=/^[a-f0-9]{32}$/i;
const day=t=>new Date(t).toDateString();
const terminal=e=>['done','error','idle'].includes(e?.state);

// Start at a trusted home and check each component, not just the final file.
// Paths are enumerated, never interpolated from command or title metadata.
function safe(home,file,directory=false){
 const rel=path.relative(home,file);
 if(path.isAbsolute(rel)||rel.split(path.sep).includes('..'))return false;
 let p=home;
 try{
  for(const part of rel.split(path.sep)){
   p=path.join(p,part);
   const st=fs.lstatSync(p);
   if(st.isSymbolicLink()||(!(p===file&&!directory)&&!st.isDirectory()))return false;
   if(p===file&&!directory)return st.isFile();
  }
  return directory;
 }catch{return false}
}
async function discover(feed,files){
 const roots=[{root:feed.root}];
 const orca=path.join(feed.home,'Library/Application Support/Orca/agy-sessions');
 if(feed.key==='agy'&&safe(feed.home,orca,true)){
  for(const dir of await files(orca)){
   if(dir.isDirectory()&&scopeName.test(dir.name))roots.push({scope:dir.name,root:path.join(orca,dir.name)});
  }
 }
 const result=[];
 for(const {scope,root} of roots){
  const brain=path.join(root,'brain');
  if(!safe(feed.home,brain,true))continue;
  for(const dir of await files(brain)){
   if(!dir.isDirectory()||!uuid.test(dir.name))continue;
   const file=path.join(brain,dir.name,'.system_generated/logs/transcript.jsonl');
   if(!safe(feed.home,file))continue;
   const st=await fs.promises.lstat(file).catch(()=>null);
   if(st?.isFile()&&st.mtimeMs>=feed.cutoff)result.push({scope,root,file,id:dir.name.toLowerCase(),sig:[st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join('/')});
  }
 }
 return result;
}
function newer(a,b){
 if(!a)return b;
 if(!b)return a;
 if(a.time!==b.time)return a.time>b.time?a:b;
 if(a.rank!==b.rank)return a.rank>b.rank?a:b;
 return (a.seq??-1)>(b.seq??-1)?a:b;
}
function mergeLog(row,info,file,scope){
 if(scope){if(row.scope&&row.scope!==scope)row.conflict=true;row.scope=scope}
 row.at=Math.max(row.at,info.at);
 if(info.turn && (info.turn>row.turn||info.turn===row.turn&&info.turnSeq>(row.turnSeq??-1))){
  row.turn=info.turn;row.turnSeq=info.turnSeq;
 }
 for(const [tag,value] of info.usage)row.usage.set(tag,value);
 if(info.event)row.log=newer(row.log,{time:info.eventAt,rank:terminal(info.event)?3:1,
  event:info.event,final:info.final,seq:info.seq,
  ref:info.answer?.turn?{file,scope,sig:info.sig,...info.answer}:null});
}
function resolve(row,md,acp,signal,now){
 let candidate=row.log;
 // Open alone is not a new turn. Only use it as a busy guard with input.
 const openTurn=acp?.state==='open'&&row.turn>0&&acp.at>=row.turn-1000;
 // DONE refers to a planner step. Require a fresh idle summary, no tool
 // call, and no currently running ACP turn before inferring completion.
 if(candidate?.final&&md.status==='CASCADE_RUN_STATUS_IDLE'&&!md.busy&&!openTurn&&
    md.modified>=row.at&&md.modified<=now+60000&&
    !(acp?.state==='running'&&acp.at>=row.turn)&&
    !(signal&&signal.time>candidate.time&&!terminal(signal.event))){
  candidate={time:md.modified,event:{state:'done'},rank:2,inferred:true};
 }
 if(acp&&acp.at>=row.turn){
  const end=acp.state==='settled'&&({success:'done',failure:'error',interruption:'idle'})[acp.outcome];
  if(end){
   const evidence={time:acp.at,rank:5,event:{state:end}};
   // A summary can be written after the authoritative outcome of this turn.
   const sameTurn=row.turn>0&&candidate?.final;
   if(sameTurn)evidence.time=Math.max(evidence.time,candidate.time);
   candidate=candidate?.inferred||sameTurn?evidence:newer(candidate,evidence);
  }else if(acp.state==='running'&&(!candidate||candidate.time<acp.at)){
   candidate={time:acp.at,rank:0,event:{state:'thinking'}};
  }
 }
 if(signal&&signal.time>=row.turn){
  const hook={time:signal.time,rank:terminal(signal.event)?4:1,event:signal.event,cwd:signal.cwd};
  if(terminal(signal.event)&&row.turn>0&&candidate?.final)hook.time=Math.max(hook.time,candidate.time);
  candidate=candidate?.inferred&&terminal(signal.event)?hook:newer(candidate,hook);
 }
 return candidate;
}
function emit(feed,id,row,next){
 if(!next)return;
 const prior=feed.delivered.get(id);
 const fresh=feed.key==='agy'&&prior&&row.turn>0&&
  (row.turn>prior.time||row.turn===prior.time&&row.turnSeq>(prior.inputSeq??Infinity));
 next={...next,inputSeq:row.turnSeq};
 if(prior){
  if(!fresh&&newer(prior,next)===prior)return;
  if(!fresh&&next.time===prior.time&&next.event.state===prior.event.state&&next.event.tool_name===prior.event.tool_name)return;
  // Repeated Stop, summary refresh and late copies must not restart the
  // one-shot timer. A subsequent user input starts a fresh turn.
  if(!fresh&&terminal(prior.event)&&row.turn<=prior.time){
   if(next.event.state===prior.event.state||next.inferred||next.time===prior.time&&next.rank<=prior.rank)return;
   if(next.final&&row.turn>0)return;
  }
 }
 feed.delivered.set(id,next);
 if(next.time<feed.started||next.inferred&&row.log.time<feed.started)return;
 if(feed.preview?.pending?.id===id){
  feed.preview.pending=null;
  // An identical status phrase must still replace the previous excerpt.
  feed.core.lastEmitted=null;
 }
 feed.push(id,next.event,next.cwd,!!fresh);
 if(next.event.state==='done')feed.preview?.completed(id,next);
}
async function scan(feed,force,{files,parse,meta,acpActivity,summaries}){
 const now=Date.now(),today=day(now);
 feed.cutoff=Math.min(new Date(now).setHours(0,0,0,0),now-hour);
 const sources=await discover(feed,files);
 if(feed.stopped)return;
 const lifecycle=await acpActivity(feed.home,feed.key,now);
 const acp=new Map();
 for(const v of lifecycle){
  if(!uuid.test(v.id)||!Number.isFinite(v.at)||v.at>now+60000)continue;
  const id=v.id.toLowerCase();
  if(!acp.has(id)||acp.get(id).at<v.at)acp.set(id,v);
 }
 for(const [id,v] of feed.live)if(now-v.time>=hour)feed.live.delete(id);
 const ids=new Set([...sources.map(s=>s.id),...acp.keys(),...feed.live.keys()]);
 const metadata=await meta(feed.home,feed.root,feed.key,[...ids]);
 if(feed.stopped)return;
 const rows=new Map(),active=new Set();
 const row=id=>{
  if(!rows.has(id))rows.set(id,{id,at:0,turn:0,usage:new Map()});
  return rows.get(id);
 };
 let errors=0,changed=force;
 for(const {id,file,root,scope,sig} of sources){
  if(feed.stopped)return;
  const md=metadata.get(id)||{};
  if(scope&&!md.unique)continue;
  const old=feed.sources.get(file);
  let info=old?.sig===sig&&old.day===today?old:null;
  if(!info){
   try{info=await parse(file,id,feed.key,now,feed)}catch{errors++;continue}
   if(!info||feed.stopped)continue;
   info.sig=sig;info.day=today;
   feed.sources.set(file,info);changed=true;
  }
  active.add(file);
  if(scope){
   const summary=await summaries(feed.home,root,[id]);
   const scoped=summary.get(id);
   if(scoped?.nested)md.nested=true;
   if(scoped&&(!md.modified||scoped.modified>=md.modified)){
    metadata.set(id,{...md,...scoped,nested:scoped.nested||md.nested});
   }
  }
  mergeLog(row(id),info,file,scope);
 }
 if(feed.stopped)return;
 for(const f of feed.sources.keys())if(!active.has(f))feed.sources.delete(f);
 for(const [id,v]of acp){
  if(!metadata.get(id)?.unique||!['running','settled'].includes(v.state))continue;
  row(id).at=Math.max(row(id).at,v.at);
 }
 for(const [id,v]of feed.live){
  if(v.scope&&(!metadata.get(id)?.unique||!sources.some(s=>s.scope===v.scope&&s.id===id)))continue;
  const r=row(id);r.at=Math.max(r.at,v.time);r.signal=v;
  if(v.begin)r.turn=Math.max(r.turn,v.time);
 }
 // Keep the current day's counters through truncation or log rotation.
 // Do not revive an old action or silently attribute an unmapped scoped file.
 if(feed.usageDay!==today){feed.usageDay=today;feed.ledger.clear()}
 for(const [id,r]of rows){
  if(metadata.get(id)?.nested)continue;
  const counts=feed.ledger.get(id)||new Map();
  for(const [tag,v]of r.usage)counts.set(tag,v);
  if(counts.size)feed.ledger.set(id,counts);
 }
 const previous=feed.meta;feed.meta=metadata;feed.acp=acp;
 let n=0,used=false;
 for(const [id,counts]of feed.ledger){
  if(metadata.get(id)?.nested)continue;
  for(const [tag,v]of counts){
   if(feed.claim&&!feed.claim(id,v.seq,v.at,v.n,tag))continue;
   n+=v.n;used=true;
  }
 }
 const pending=[];
 for(const [id,r]of rows){
  const md=metadata.get(id)||{};
  if(md.nested)continue;
  if(md.title!==previous.get(id)?.title||md.alias!==previous.get(id)?.alias||md.orca!==previous.get(id)?.orca)changed=true;
  if(now-r.at>=hour)continue;
  feed.note(id,r.at,r.signal?.cwd);
  const next=resolve(r,md,md.unique&&acp.get(id),r.signal,now);
  if(next)pending.push({r,next});
 }
 for(const id of feed.delivered.keys())if(!rows.has(id)&&now-feed.delivered.get(id).time>=hour)feed.delivered.delete(id);
 for(const {r,next}of pending.sort((a,b)=>a.next.time-b.next.time))emit(feed,r.id,r,next);
 await feed.preview?.reconcile(rows,metadata,safe);
 if(feed.stopped)return;
 feed.cache=rows;
 const count=feed.recent.list().length;
 const state=errors?'有记录暂时无法读取':count?'已接入 · 最近一小时 '+count+' 个会话':!fs.existsSync(feed.root)?'尚无本机记录目录':'已接入 · 最近一小时暂无活动';
 feed.error=errors?state:null;
 const usage=used?n:null;
 if(changed||state!==feed.state||usage!==feed.usage){feed.state=state;feed.usage=usage;feed.notify()}
}
module.exports={scan,safe,resolve,emit};
