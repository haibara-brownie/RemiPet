'use strict';
// Everything in this module is passive until the menu confirms start().
const fs=require('fs'), os=require('os'), path=require('path');
const {startServer}=require('./server');
const {Metering}=require('./metering');
const {CodexWatcher}=require('./codex-watch');
const {focusTerminal}=require('./focus');
const {BASE_PORT,readRuntimePort}=require('./transport');

const {ClaudeSetup}=require('./claude-setup');
function settings(port,data){
 const status=new ClaudeSetup(data,os.homedir(),port).status();
 if(!status.installed)throw Error('Claude Hook '+status.label+'。'+(status.tip||'请在本机 Hook 管理中检查。'));
}
function legacyLayout(scales) {
  const file=path.join(os.homedir(),'.remi-pet','config.json');
  const old=JSON.parse(fs.readFileSync(file,'utf8'));
  const result={pets:{}};
  if(scales.includes(old.scale))result.scale=old.scale;
  for(const k of ['codex','claude']) {
    const p=old.pets?.[k]||(k==='claude'?old:null);
    if(Number.isInteger(p?.x)&&Number.isInteger(p?.y))result.pets[k]={x:p.x,y:p.y};
  }
  return result;
}
const {Recent}=require('./recent');
const {Feed}=require('./clients');
const names={codex:'Codex',claude:'Claude Code',agy:'agy CLI',antigravity:'Antigravity 桌面',dsh:'DeepSeek Harness'};
const keys=Object.keys(names);
class Work {
 constructor({data,rt,permissions,notify,reset,blocked,bridge,agyReplySummary=false}){
  this.agyReplySummary=agyReplySummary===true;
  this.dir=path.join(data,'usage');this.rt=rt;this.permissions=permissions;
  this.notify=notify;this.reset=reset;this.blocked=blocked;this.bridge=bridge;this.port=BASE_PORT;
  this.active=new Set();this.recent={};this.feeds=new Map();this.errors={};this.pending=null;
  this.activities=new Set();this.owners=new Map();
 }
 setAgyReplySummary(on){
  this.agyReplySummary=on===true;
  this.feeds.get('agy')?.preview.set(this.agyReplySummary);
  this.notify();
 }
 enabled(k){return this.active.has(k)}
 get mode(){
  if(!this.active.size)return this.pending?'starting':'demo';
  if(this.active.size===1)return this.active.values().next().value;
  return this.active.size===2&&this.enabled('codex')&&this.enabled('claude')?'both':'mixed';
 }
 get message(){return Object.values(this.errors).filter(Boolean).join(' ')}
 schedule(){
  if(!this.update)this.update=setTimeout(()=>{this.update=null;if(this.active.size)this.notify()},300);
 }
 signal(k){
  if(!this.enabled(k))return;
  this.activities.add(k);this.schedule();
 }
 pick(k,id){
  if(!this.enabled(k))return;
  const list=this.recent[k];
  if(id&&!list.list().some(r=>r.id===id))return this.notify();
  if(k==='claude'&&id)this.permissions.retain(id);
  this.feeds.get(k)?.preview?.clear();
  this.rt[k].core.select(id);this.notify();
 }
 menus(){
  return keys.filter(k=>this.enabled(k)).map(k=>{
   const core=this.rt[k].core,list=this.recent[k];
   return {label:names[k]+' · 监听会话',submenu:list.menu(core,id=>this.pick(k,id),()=>{
    if(this.recent[k]!==list)return;
    if(this.feeds.has(k))return this.feeds.get(k).scan(true);
    if(k==='codex')this.watcher?.rescan(false);
    if(k==='claude')this.meter?.scan();
    list.refreshTitles();this.notify();
   })};
  });
 }
 async connect(k){
  if(!keys.includes(k)||this.enabled(k)||k==='claude'&&this.pending)return;
  delete this.errors[k];
  const core=this.rt[k].core;
  try{
   if(k==='claude'){
    const checkHook=()=>settings(this.port,path.dirname(this.dir));
    checkHook();
    const port=readRuntimePort();
    if(port&&port!==this.port)throw Error('原版已有运行端口记录，请先退出原版。');
    const ticket={};this.pending=ticket;this.notify();
    await new Promise((resolve,reject)=>{
     ticket.server=startServer({
      global:()=>core.global(),
      handleEvent:b=>{
       if(!this.enabled(k)||this.server!==ticket.server)return;
       this.signal(k);
       this.recent[k].note(b.session_id,b.cwd,b.terminal,Date.now(),b.event==='SessionEnd');
       core.handleEvent(b);
      }},e=>e?reject(e):resolve(),{port:this.port,permissions:{add:(res,p)=>{
       const rt=this.rt[k];
       if(!this.enabled(k)||this.server!==ticket.server||!rt.win?.isVisible()||!rt.ready)return res.destroy();
       this.signal(k);this.recent[k].note(p.sessionId,p.cwd);
       if(core.selectedId&&core.selectedId!==p.sessionId)return res.destroy();
       this.permissions.add(res,p);
      }}});
    }).catch(e=>{if(this.pending===ticket)throw e});
    if(this.pending!==ticket){ticket.server.close();return}
    this.pending=null;
    this.server=ticket.server;
    this.server.on('error',()=>{if(this.server===ticket.server)this.fail(k,'监听中断，请重试。')});
    this.recent[k]=new Recent(k,()=>this.schedule());
    this.meter=new Metering(this.dir);this.meter.recent=this.recent[k];
    this.meter.onUsage=()=>this.schedule();this.meter.start();
    let cycle=0;
    this.guard=setInterval(()=>{
     if(++cycle%15===0){
      try{checkHook()}catch(e){
       this.fail(k,e.message.startsWith('Claude Hook ')?e.message:'无法检查 Claude Hook，请重试。');return
      }
     }
     const p=readRuntimePort();
     if(p&&p!==this.port)this.fail(k,'检测到原版并行启动，Claude 已停止。');
    },2000);this.guard.unref?.();
   }else if(k==='codex'){
    this.recent[k]=new Recent(k,()=>this.schedule());
    this.watcher=new CodexWatcher(core,this.dir);
    this.watcher.recent=this.recent[k];this.watcher.onActivity=()=>this.signal(k);
    this.watcher.start();
   }else{
    const feed=new Feed(k,core,()=>this.schedule(),{canShow:()=>this.rt[k]?.ready&&this.rt[k]?.win?.isVisible(),signals:k==='dsh'?null:f=>this.bridge.drain(f)});
    feed.preview?.set(this.agyReplySummary);
    feed.onActivity=()=>this.signal(k);
    // An exact mirror has a single owner for this connection lifetime.
    feed.claim=(id,seq,at,n,identity)=>{
      const day=new Date().toDateString();
      if(this.ownerDay!==day){this.owners.clear();this.ownerDay=day}
      const tag=identity?id+'/'+identity:[id,seq,at,n].join('/');
      if(!this.owners.has(tag))this.owners.set(tag,k);
      return this.owners.get(tag)===k;
    };
    this.feeds.set(k,feed);this.recent[k]=feed.recent;
   }
   this.active.add(k);
   this.reset(k,true);
   this.feeds.get(k)?.start();
   if(!this.refresh)this.refresh=setInterval(()=>{
    for(const name of ['claude','codex'])this.recent[name]?.refreshTitles();
    this.notify();
   },30000);
   this.refresh.unref?.();this.notify();
  }catch(e){
   this.fail(k,e.code==='EADDRINUSE'?'端口已占用，请先退出 Spine。未改端口。':
    (k==='claude'&&/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'接入失败，请检查本机权限。'));
  }
 }
 fail(k,reason){
  this.errors[k]=reason;
  this.disconnect(k);
 }
 disconnect(k,quiet=false){
  const was=this.active.delete(k);
  this.activities.delete(k);
  if(k==='claude'){
   if(this.pending){const t=this.pending;this.pending=null;t.server?.close()}
   clearInterval(this.guard);this.guard=null;
   this.permissions.cleanup();
   this.server?.close();this.server?.closeAllConnections();this.server=null;
   this.meter?.stop();this.meter=null;
  }else if(k==='codex'){this.watcher?.stop();this.watcher=null}
  else if(this.feeds.has(k)){
   this.bridge.release(k);this.feeds.get(k).stop();this.feeds.delete(k);
   if(!this.feeds.has('agy')&&!this.feeds.has('antigravity'))this.owners.clear();
  }
  this.recent[k]?.close();delete this.recent[k];
  if(was&&!quiet)this.reset(k,false);
  if(!this.active.size){
   clearInterval(this.refresh);this.refresh=null;
   clearTimeout(this.update);this.update=null;
  }
  if(!quiet)this.notify();
 }
 stop(message='',quitting=false){
  for(const k of keys)if(this.enabled(k)||k==='claude'&&this.pending)this.disconnect(k,quitting);
  if(!quitting){this.errors={};this.notify()}
 }
 summary(k){
  const on=this.enabled(k),pending=k==='claude'&&!!this.pending,core=this.rt[k]?.core;
  const feed=this.feeds.get(k);
  const count=on?this.recent[k].list().length:0;
  const error=this.errors[k]||feed?.error||'';
  const known=this.activities.has(k)||count>0;
  const status=error?'failed':pending?'starting':!on?'off':known?'live':'waiting';
  const totals=on&&k==='claude'?this.meter.today():null;
  const value=on?(k==='codex'?this.watcher.todayTokens():totals?.tokens??feed?.usage):null;
  const usage=Number.isFinite(value)&&value>0?value:null;
  const g=on?core.global():null;
  return {key:k,name:names[k],on,pending,status,error,count,
   usage,manual:on&&!!core.selectedId,visible:!!this.rt[k]?.win?.isVisible(),
   context:g?.contextTokens??null,percent:g?.contextPercent??null,
   cost:usage&&Number.isFinite(totals?.cost)?totals.cost:null,
   output:usage&&Number.isFinite(totals?.output)?totals.output:null,
   state:g?.state||null,port:on&&k==='claude'?this.port:null,
   selectedInactive:on&&!!core.selectedId&&!this.recent[k].list().some(v=>v.id===core.selectedId)};
 }
  focus(agent,target) {
    const core=this.rt[agent].core;
    const g=core.global();
    const card=agent==='claude' && this.permissions.first();
    if(card)g.terminal=core.sessions.get(card.sessionId)?.terminal;
    if(!g.terminal || (!card && !['waiting','done'].includes(g.state)))return;
    if((card?.id||g.terminal.sessionId)!==target)return;
    focusTerminal(g.terminal,err=>{
      if(err && this.enabled(agent)) this.blocked(err.message);
    });
  }
}
module.exports={Work,legacyLayout,names,keys};
