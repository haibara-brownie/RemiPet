'use strict';
// Deliberately exclude first_user_message, transcript bodies and CLI summary text.
const fs=require('fs'),path=require('path'),os=require('os');
const {execFile}=require('node:child_process');
const uuid=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
function caption(raw){
 if(typeof raw!=='string')return '';
 const s=raw.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+/g,' ').replace(/\s+/g,' ').trim();
 if(!s||/(?:sk-|gh[pous]_|Bearer\s+|\/Users\/|\/home\/|(?:token|api_key|password)\s*[:=])/i.test(s))return '';
 const a=Array.from(s);return a.length>40?a.slice(0,26).join('')+'…'+a.slice(-12).join(''):s;
}
async function query(db,sql){
 try{await fs.promises.access(db)}catch{return []}
 return new Promise(resolve=>execFile('/usr/bin/sqlite3',['-readonly','-json',db,sql],{timeout:2800,maxBuffer:1024*1024},(err,out)=>{
   try{resolve(err?[]:JSON.parse(out))}catch{resolve([])}
 }));
}
async function end(file,n){
 let fd;
 try{
  fd=await fs.promises.open(file,'r');const size=(await fd.stat()).size;
  const len=Math.min(n,size),buf=Buffer.alloc(len);
  await fd.read(buf,0,len,size-len);
  const lines=buf.toString('utf8').split('\n');
  if(size>n)lines.shift();
  return lines;
 }catch{return []}finally{await fd?.close().catch(()=>{})}
}
async function resolveNames(provider,rows,home=os.homedir()){
 const wanted=new Set(rows.map(v=>v.id).filter(id=>uuid.test(id)).map(id=>id.toLowerCase()));
 const result=new Map();
 if(!wanted.size)return result;
 const codex=provider==='codex',field=codex?'threadId':'sessionId';
 const ids=Array.from(wanted,k=>"'"+k+"'").join(',');
 const orca=path.join(home,'Library/Application Support/Orca/agent-session-domain.db');
 const matches=await query(orca,`SELECT lower(json_extract(h.value,'$.handle.${field}')) AS k,
 max(json_extract(r.record_json,'$.conversationName')) AS n FROM agent_session_records r,
 json_each(r.record_json,'$.providerHandleChain') h
 WHERE json_extract(r.record_json,'$.provider')='${provider}' AND json_extract(h.value,'$.handle.provider')='${provider}'
 AND lower(json_extract(h.value,'$.handle.${field}')) IN (${ids}) GROUP BY k HAVING count(DISTINCT r.session_id)=1`);
 for(const {k,n}of matches)result.set(k,{title:caption(n),orca:true});
 const fallback=(id,value)=>{
   if(typeof id!=='string')return;
   const k=id.toLowerCase(),title=caption(value);
   if(wanted.has(k)&&title&&!result.get(k)?.title)result.set(k,{...result.get(k),title});
 };
 if(codex && [...wanted].some(k=>!result.get(k)?.title)){
  const root=process.env.CODEX_HOME||path.join(home,'.codex');
  const names=await query(path.join(root,'state_5.sqlite'),"SELECT lower(id) k,name FROM threads WHERE lower(id) IN ("+ids+") AND name IS NOT NULL");
  for(const row of names)fallback(row.k,row.name);
  for(const line of (await end(path.join(root,'session_index.jsonl'),1048576)).reverse()){
   try{const row=JSON.parse(line);fallback(row.id,row.thread_name)}catch{}
  }
 }else if(!codex){
  for(const r of rows){
   if(!r.file||result.get(r.id.toLowerCase())?.title)continue;
   let custom,auto;
   for(const line of await end(r.file,131072)){
    if(!/"type"\s*:\s*"(?:custom-title|ai-title)"/.test(line.slice(0,100)))continue;
    try{
     const e=JSON.parse(line);if(e.sessionId!==r.id)continue;
     if(e.type==='custom-title')custom=e.customTitle;
     if(e.type==='ai-title')auto=e.aiTitle;
    }catch{}
   }
   fallback(r.id,custom||auto);
  }
 }
 return result;
}
module.exports={resolveNames,caption};
