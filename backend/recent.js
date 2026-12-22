'use strict';
// In memory only. The two providers never share an ID namespace or a selection.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {resolveNames}=require('./titles');
const HOUR=3600000;
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
function project(raw){
 if(typeof raw!=='string')return '';
 const name=path.basename(raw).trim();
 if(!name||/[\x00-\x1f\x7f/\\&\u202a-\u202e\u2066-\u2069]|(?:token|secret|password|api[_-]?key|sk-|gh[pous]_)/i.test(name)||/[a-z\d_-]{35,}/i.test(name))return '';
 return Array.from(name).slice(0,26).join('');
}
function source(meta={}){
 if(meta.kind==='orca'||meta.bundle_id==='com.stablyai.orca'||meta.entrypoint==='orca')return 'Orca';
 if(meta.kind==='codex-desktop'||meta.bundle_id==='com.anthropic.claudefordesktop'||/^(claude-desktop|desktop|local-agent)$/i.test(meta.entrypoint))return '桌面';
 if(meta.kind==='codex-cli'||meta.term_program||meta.tty||meta.entrypoint==='cli')return 'CLI';
 return ({headless:'Exec',ide:'VS Code'})[meta.kind]||'';
}
function tail(file,size){
 const fd=fs.openSync(file,'r');
 try{
  const count=Math.min(65536,size),buf=Buffer.alloc(count);
  const n=fs.readSync(fd,buf,0,count,size-count);
  const rows=buf.toString('utf8',0,n).split('\n');
  if(count<size)rows.shift();
  return rows.reverse();
 }finally{fs.closeSync(fd)}
}
class Recent {
 constructor(provider,notify){
  this.provider=provider;this.rows=new Map();this.notify=notify;
 }
 note(id,cwd,terminal,when=Date.now(),ended=false){
  if(typeof id!=='string'||!id||id==='unknown'||id.length>160||/^agent-|^subagent/i.test(id))return;
  const now=Date.now(),old=this.rows.get(id);
  if(!Number.isFinite(when)||when>now+60000||now-when>=HOUR||old?.at>when)return;
  const row={...old,id,at:Math.min(now,when),name:project(cwd)||old?.name||'项目未知',
    origin:source(terminal)||old?.origin||'来源未知',ended};
  this.rows.set(id,row);
  if(!old&&['codex','claude'].includes(this.provider))this.refreshTitles();
  if(!old||old.ended!==ended||old.origin!==row.origin||old.name!==row.name)this.notify();
 }
 refreshTitles(){
  if(this.closed)return;
  if(this.scheduled||this.loading){this.again=true;return}
  this.scheduled=setTimeout(async()=>{
   this.scheduled=null;this.loading=true;this.again=false;
   try{
    const names=await resolveNames(this.provider,this.list());
    let changed=false;
    for(const row of this.rows.values()){
     const name=names.get(row.id.toLowerCase());
     if((row.title||'')!==(name?.title||'')||!!row.orca!==!!name?.orca)changed=true;
     row.title=name?.title;row.orca=name?.orca;
    }
    if(!this.closed&&changed)this.notify();
   }catch{}finally{this.loading=false;if(this.again)this.refreshTitles()}
  },130);this.scheduled.unref?.();
 }
 close(){this.closed=true;clearTimeout(this.scheduled)}
 history(file,st,rec,terminal){
  if(Date.now()-st.mtimeMs>=HOUR||!st.isFile()||!st.size||rec?.ignore)return;
  try{
   for(const line of tail(file,st.size)){
    if(!line)continue;
    // Inspect only recent activity metadata. Never feed a historical row to Core or billing.
    if(rec){
     if(!/"type"\s*:\s*"(?:response_item|event_msg|compacted|turn_context)"/.test(line.slice(0,160)))continue;
     const stamp=/"timestamp"\s*:\s*"([^"]{1,36})"/.exec(line.slice(0,155));
     const ended=/"payload"\s*:\s*\{\s*"type"\s*:\s*"(?:session_end|session_closed)"/.test(line.slice(0,222));
     return this.note(rec.sid,rec.cwd,terminal,stamp?Date.parse(stamp[1]):st.mtimeMs,ended);
    }
    let e;try{e=JSON.parse(line)}catch{continue}
    if(!['assistant','user','system'].includes(e.type)||e.isSidechain||e.agentId||e.isMeta)continue;
    if(!e.sessionId)continue;
    const ts=e.timestamp?Date.parse(e.timestamp):st.mtimeMs;
    this.note(e.sessionId,e.cwd,{entrypoint:e.entrypoint},ts);
    const row=this.rows.get(e.sessionId);if(row)row.file=file;return;
   }
   // A long final record may not fit in the bounded metadata window.
   if(rec && st.size>65536 && terminal?.kind && terminal.kind!=='unresolved')
     this.note(rec.sid,rec.cwd,terminal,st.mtimeMs);
  }catch{}
 }
 list(now=Date.now()){
  const out=[];
  for(const [id,v]of this.rows){
   if(now-v.at>=HOUR){this.rows.delete(id);continue}
   if(!v.ended)out.push(v);
  }
  return out.sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
 }
 menu(core,pick,refresh){
  const now=Date.now(),rows=this.list(now),selected=core.selectedId;
  const items=[{label:'自动跟随',type:'checkbox',checked:!selected,click:()=>pick(null)},
    {label:'最近 60 分钟有活动 · 可能已关闭',enabled:false}];
  const tags=new Set();
  for(const r of rows){
   let hash=crypto.createHash('sha256').update(r.id).digest('hex');
   let tag=uuid.test(r.id)?r.id.slice(-8):hash.slice(0,8);
   while(tags.has(tag)){tag+='-'+hash.slice(0,4);hash=hash.slice(4)}
   tags.add(tag);
   const min=Math.floor((now-r.at)/60000);
   const name=r.title||'未命名';
   const duplicate=!r.title||rows.some(v=>v!==r&&v.title===r.title);
   items.push({label:name+' · '+(r.orca?'Orca':r.origin)+' · '+r.name+' · '+(min?min+' 分钟前':'刚刚')+(duplicate?' · '+tag:''),
    type:'checkbox',checked:r.id===selected,click:()=>pick(r.id)});
  }
  if(selected&&!rows.some(v=>v.id===selected))
    items.push({label:'已选会话已结束或超时 · 不自动切换',type:'checkbox',checked:true,enabled:false});
  if(!rows.length)items.push({label:'暂无可选会话',enabled:false});
  items.push({type:'separator'},{label:'刷新列表',click:refresh});
  return items;
 }
}
module.exports={Recent,HOUR};
