'use strict';
const fs=require('node:fs');
const {createInterface}=require('node:readline');

// Skip string bodies before JSON.parse. Only activity metadata is decoded.
function metadata(line){
 let key='',end=0;
 return JSON.parse(line.replace(/"(?:[^"\\]|\\.)*"/g,(token,start)=>{
  const before=line.slice(end,start);end=start+token.length;
  let after=end;
  while(/\s/.test(line[after]||''))after++;
  if(line[after]===':'){key=token;return token}
  return /^\s*:\s*$/.test(before)&&['"type"','"created_at"','"status"','"name"'].includes(key)?token:'""';
 }));
}

// Conservative first-sentence excerpt. If in doubt emit only the state.
function excerpt(raw){
 if(typeof raw!=='string'||!raw.trim()||raw.length>65536)return '';
 const clean=raw.normalize('NFKC');
 if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff<>]|\x60{3}|~~~|-----BEGIN|(?:^|\n)\s*[\[{]/u.test(clean))return '';
 if(/(?:thought|thinking|reasoning|chain.of.thought|analysis|tool.?call|tool.?result|system.?prompt|user.?input|assistant:|思考过程|内部推理|推理过程|工具调用|用户输入|系统提示|用户消息)/i.test(clean))return '';
 if(/(?:api.?key|token|bearer|basic\s+[a-z0-9]|password|passwd|secret|credential|authorization|cookie|private.?key|access.?key|client.?id|session.?id|ssh-|sk[-_]|gh[pousr]_|github_pat_|AKIA|AIza|xox[baprs]-|密[钥碼码]|口令|令牌|凭据|验证码|私钥|机密|助记词|授权码|秘钥|[a-z0-9_+=/-]{16,}|\d{6}|@|:\/\/|[A-Z]:\\|\/(?:Users|home|private|etc)\/)/i.test(clean))return '';
 const text=raw.trim().replace(/^[#*•\-\s]+/u,'').replace(/[*_\x60]/gu,'').replace(/[\t ]+/g,' ');
 const first=text.match(/^[^\n\r。！？!?]*?(?:[。！？!?]|\.(?=\s|$)|(?=[\n\r]|$))/u)?.[0]?.trim();
 if(!first||!/\p{L}/u.test(first))return '';
 const parts=[];
 for(const x of new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(first)){
  if(x.segment.length>12)return '';
  if(parts.length===32)return parts.join('')+'…';
  parts.push(x.segment);
 }
 return parts.join('');
}

const signature=st=>[st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs].join('/');
async function readFinal(ref,current){
 if(!current())return '';
 let handle;
 try{
  handle=await fs.promises.open(ref.file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  if(!current()||signature(await handle.stat())!==ref.sig)return '';
  const lines=createInterface({input:handle.createReadStream({autoClose:false}),crlfDelay:Infinity});
  let index=0;
  for await(const line of lines){
   if(!current())break;
   if(++index!==ref.line)continue;
   if(line.length>1048576||signature(await handle.stat())!==ref.sig||!current())break;
   const row=JSON.parse(line);
   if(row.type!=='PLANNER_RESPONSE'||row.status!=='DONE'||row.step_index!==ref.seq||
     Date.parse(row.created_at)!==ref.at||row.tool_calls!=null&&(!Array.isArray(row.tool_calls)||row.tool_calls.length)||
     row.role&&row.role!=='assistant'||row.source&&!['MODEL','ASSISTANT'].includes(row.source)||row.is_hidden||row.hidden||row.internal||row.visibility&&row.visibility!=='visible')break;
   return excerpt(row.content);
  }
 }catch{}finally{if(handle)await handle.close().catch(()=>{})}
 return '';
}

class ReplyPreview{
 constructor(feed,canShow){
  this.feed=feed;this.canShow=canShow;this.set(false);
 }
 set(enabled){
  this.enabled=enabled===true;
  this.clear();
 }
 clear(){
  const showing=!!this.pending?.text;
  this.since=Date.now();this.pending=null;
  if(showing&&!this.feed.stopped)this.feed.core.poke();
 }
 eligible(id){
  const {core,stopped}=this.feed;
  const sess=core.sessions.get(id);
  return this.enabled&&!stopped&&this.canShow()&&sess?.state==='done'&&core.winner()===sess&&Date.now()<sess.expiresAt;
 }
 completed(id,next){
  if(!this.eligible(id)||next.time<this.since)return;
  this.pending={id,time:next.time,serial:this.feed.core.sessions.get(id).serial};
 }
 current(ticket){
  return ticket===this.pending&&this.eligible(ticket.id)&&this.feed.core.sessions.get(ticket.id).serial===ticket.serial;
 }
 display(state,width=260){
  const p=this.pending;
  if(!p)return;
  if(!this.current(p)||state.terminal?.sessionId!==p.id){this.pending=null;return}
  if(p.text){
   const max=width<150?16:width<195?26:32;
   const chars=Array.from(new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(p.text),s=>s.segment);
   const clipped=chars.length>max?chars.slice(0,max).join('')+'…':p.text;
   state.bubble=(state.bubble||'')+'\n摘要：'+clipped;
  }
 }
 async reconcile(rows,metadata,safe){
  const p=this.pending;if(!p)return;
  const r=rows.get(p.id),md=metadata.get(p.id);
  if(!this.current(p)||!r||md?.nested||md?.orca&&!md.unique||r.turn>p.time||r.conflict){
   this.pending=null;if(p.text&&!this.feed.stopped)this.feed.core.poke();return;
  }
  // A terminal signal can precede the matching final row. Never extend TTL.
  const ref=r.log?.ref;
  if(p.text||!ref||ref.turn!==r.turn||ref.turn<this.since||r.scope&&ref.scope!==r.scope||ref.at<ref.turn||
    ref.at>p.time+3000||ref.seq<=ref.turnSeq||ref.sig===p.tried||!safe(this.feed.home,ref.file))return;
  p.tried=ref.sig;
  const text=await readFinal(ref,()=>this.current(p));
  if(!text||!this.current(p))return;
  p.text=text;
  this.feed.core.poke();
 }
}
module.exports={metadata,excerpt,ReplyPreview};
