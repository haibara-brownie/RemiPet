'use strict';
const fs=require('fs'), path=require('path'), os=require('os');
const {execFile}=require('child_process');
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s);
const tty=s=>typeof s==='string'&&/^\/dev\/tty[A-Za-z0-9]+$/.test(s);
const ORCA='com.stablyai.orca',DESKTOP='com.openai.codex';
const terminals={
 Apple_Terminal:'com.apple.Terminal','iTerm.app':'com.googlecode.iterm2',
 WezTerm:'com.github.wez.wezterm',kitty:'net.kovidgoyal.kitty',
 Alacritty:'org.alacritty',ghostty:'com.mitchellh.ghostty',
 WarpTerminal:'dev.warp.Warp',vscode:'com.microsoft.VSCode'
};
const allowed=new Set(["com.google.antigravity",...Object.values(terminals),ORCA,DESKTOP,'com.anthropic.claudefordesktop']);
const home=path.join(os.homedir(),'Library','Application Support','Orca');
const db=path.join(home,'agent-session-domain.db');
const appPath='/Applications/Orca.app';
const run=(file,args,timeout=3500)=>new Promise((resolve,reject)=>execFile(file,args,{timeout,maxBuffer:2*1024*1024},(err,out)=>err?reject(err):resolve(String(out||'').trim())));
function matchQuery(provider,id){
 if(['agy','dsh'].includes(provider)&&uuid(id)){
   const agent=provider==='agy'?'antigravity':'dsh';
   return "SELECT DISTINCT r.session_id FROM agent_session_records r,json_each(r.record_json,'$.providerHandleChain') h WHERE "+
     "json_extract(r.record_json,'$.provider')='"+agent+"' AND json_extract(h.value,'$.handle.agent')='"+agent+"' AND "+
     "json_extract(h.value,'$.handle.transport')='acp' AND lower(json_extract(h.value,'$.handle.nativeId'))='"+id.toLowerCase()+"' LIMIT 2";
 }
 if(!uuid(id)||!['codex','claude'].includes(provider))throw Error('缺少有效会话标识');
 const field=provider==='codex'?'threadId':'sessionId';
 // Only return local navigation IDs. Never select messages, titles or prompts.
 return "SELECT DISTINCT r.session_id FROM agent_session_records r, json_each(r.record_json,'$.providerHandleChain') h "+
 "WHERE json_extract(r.record_json,'$.provider')='"+provider+"' AND json_extract(h.value,'$.handle.provider')='"+provider+"' "+
 "AND lower(json_extract(h.value,'$.handle."+field+"'))='"+id.toLowerCase()+"' LIMIT 2";
}
async function matches(provider,id){
 if(!uuid(id)||!fs.existsSync(db))return [];
 const result=await run('/usr/bin/sqlite3',['-readonly','-noheader',db,matchQuery(provider,id)]);
 if(!result)return [];
 const ids=result.split('\n');
 if(!ids.every(uuid))throw Error('Orca 会话映射格式不受支持');
 return ids;
}
async function reveal(id){
 if(!uuid(id))throw Error('Orca 会话 ID 无效');
 await run('/usr/bin/codesign',['-v','-R=identifier "com.stablyai.orca" and anchor apple generic and certificate leaf[subject.OU] = "6CX3WHS9HZ"',appPath],10000);
 // Installed Orca 1.4.316 renderer uses this method. Use its own local transport.
 const {RuntimeClient}=require(appPath+'/Contents/Resources/app.asar/out/cli/runtime/client.js');
 const client=new RuntimeClient(home,5000,null,null,appPath+'/Contents/Resources/bin/orca',[]);
 const call=async(method,args)=>{
   const res=await client.call(method,args,{timeoutMs:4000});
   if(!res?.result||res.ok===false||res.error||res.refusal||res.result.refusal||res.result.ok===false)
     throw Error('Orca 未完成定位');
   return res.result;
 };
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const target=await call('agentSession.reveal',{sessionId:id});
 if(target.sessionId!==id || typeof target.workspaceId!=='string'||!target.workspaceId)
   throw Error('目标会话不一致');
 const workspace=target.workspaceId, worktree='id:'+workspace;
 const status=async()=>{
   const rows=(await call('worktree.ps',{})).worktrees.filter(w=>w.worktreeId===workspace);
   if(rows.length!==1 || rows[0].hostId!=='local')throw Error('无法确认本机工作区');
   return rows[0];
 };
 const current=await status();
 // reveal can select a background tab without changing the desktop workspace.
 if(!current.isActive){
   if(current.workspaceKind!=='git')throw Error('无法切换到该工作区');
   const result=await call('worktree.activate',{worktree,navigation:'host'});
   if(result.worktreeId!==workspace)throw Error('工作区不一致');
   for(let i=0;i<8;i++){
     await pause(125);
     if((await status()).isActive)break;
     if(i===7)throw Error('工作区未激活');
   }
   await pause(350);
 }
 const inspect=async()=>{
   const w=await call('session.tabs.list',{worktree});
   const list=w.tabs.filter(t=>t.sessionId===id);
   if(w.worktree!==workspace || list.length!==1 || !list[0].id)throw Error('标签不唯一');
   return {tabId:list[0].id,selected:list[0].isActive===true && w.activeTabId===list[0].id};
 };
 const {tabId}=await inspect();
 await call('session.tabs.activate',{worktree,tabId,navigation:'host'});
 for(let i=0;i<6;i++){
   await pause(i===0?260:125);
   const now=await inspect();
   if(now.tabId!==tabId)break;
   if(now.selected && (await status()).isActive)return;
 }
 throw Error('未能确认 Orca 已选中目标标签');
}
async function running(id){
 if(!allowed.has(id))return false;
 const n=await run('/usr/bin/osascript',['-l','JavaScript','-e','ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationsWithBundleIdentifier("'+id+'").count.toString()']);
 return n==='1';
}
async function activate(id){
 if(!allowed.has(id))throw Error('客户端未识别');
 // JXA bridges NSUInteger as a decimal string on this macOS version.
 const js=`ObjC.import("AppKit");
 const items=$.NSRunningApplication.runningApplicationsWithBundleIdentifier("${id}");
 if(Number(items.count)!==1)throw Error("not unique");
 const target=items.objectAtIndex(0);
 if(Number($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier)!==Number(target.processIdentifier))target.activateWithOptions(2);
 String(target.processIdentifier);`;
 const pid=await run('/usr/bin/osascript',['-l','JavaScript','-e',js]);
 if(!/^[1-9][0-9]*$/.test(pid))throw Error('客户端进程无效');
 // NSWorkspace caches the front application until its run loop advances.
 // Read from a fresh process; do not treat activation dispatch as success.
 const readFront='ObjC.import("AppKit"); String($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier);';
 for(let i=0;i<4;i++){
   await new Promise(resolve=>setTimeout(resolve,i===0?70:140));
   if(await run('/usr/bin/osascript',['-l','JavaScript','-e',readFront])===pid)return;
 }
 throw Error('未能确认目标应用位于前台，请手动切换');
}
async function selectTTY(bundle,device){
 if(!tty(device)||!['com.apple.Terminal','com.googlecode.iterm2'].includes(bundle))throw Error('终端标识无效');
 const apple=bundle==='com.apple.Terminal';
 const match=apple?'if tty of t is deviceName then set end of found to {w,t}':
  'repeat with s in sessions of t\nif tty of s is deviceName then set end of found to {w,t,s}\nend repeat';
 const select=apple?'set selected tab of win to (item 2 of hit)\nset index of win to 1':
  'select win\ntell (item 2 of hit) to select (item 3 of hit)';
 // Resolve all matches before bringing an existing tab forward.
 const source='on run args\nset deviceName to item 1 of args\nset found to {}\nif application id "'+bundle+'" is not running then error "closed"\ntell application id "'+bundle+'"\nrepeat with w in windows\nrepeat with t in tabs of w\n'+match+'\nend repeat\nend repeat\nif (count of found) is not 1 then error "ambiguous tty"\nset hit to item 1 of found\nset win to item 1 of hit\n'+select+'\nend tell\nend run';
 await run('/usr/bin/osascript',['-e',source,device],6500);
 await activate(bundle);
}
function parseProcesses(out){
 const map=new Map();
 for(const line of out.split('\n')){
  const m=line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/);
  if(m)map.set(+m[1],{ppid:+m[2],tty:m[3],cmd:m[4]});
 }
 return map;
}
async function findCLI(t,runCommand=run){
 if(typeof t.cwd!=='string'||!path.isAbsolute(t.cwd))throw Error('缺少终端目录，未切换');
 const procs=parseProcesses(await runCommand('/bin/ps',['-axo','pid=,ppid=,tty=,comm=']));
 const list=[];
 for(const [pid,p] of procs){
  if(!/(^|\/)codex$/.test(p.cmd)||!/^tty\w+$/.test(p.tty))continue;
  const lines=(await runCommand('/usr/sbin/lsof',['-a','-p',String(pid),'-d','cwd','-Fn'])).split('\n');
  if(!lines.includes('n'+t.cwd))continue;
  let app=null,current=p;
  for(let j=0;j<32&&current;j++,current=procs.get(current.ppid)){
   const m=current.cmd.match(/^(.+?\.app)\/Contents\/MacOS\//);
   if(m){app=m[1];break}
  }
  list.push({pid,app,tty:'/dev/'+p.tty});
 }
 if(!list.length)throw Error('找不到匹配的 Codex 终端');
 let selected;
 if(uuid(t.sessionId)){
  const refs=await Promise.all(list.map(async p=>{
    const files=await runCommand('/usr/sbin/lsof',['-p',String(p.pid),'-Fn']);
    return files.split('\n').some(f=>f.startsWith('n')&&f.endsWith('-'+t.sessionId+'.jsonl'));
  }));
  const exact=list.filter((_,i)=>refs[i]);
  if(exact.length===1)selected=exact[0];
 }
 if(!selected && list.length===1)selected=list[0];
 if(!selected?.app)throw Error('无法唯一确定终端，未切换');
 const bundle=await runCommand('/usr/bin/plutil',['-extract','CFBundleIdentifier','raw',path.join(selected.app,'Contents/Info.plist')]);
 if(!Object.values(terminals).includes(bundle)&&bundle!==ORCA)throw Error('终端宿主不受支持');
 return {bundle_id:bundle,tty:selected.tty};
}
const local={matches,running,reveal,activate,selectTTY,findCLI,
 thread:id=>run('/usr/bin/open',['-b',DESKTOP,'codex://threads/'+id]),
 async confirm(label){
  const {dialog}=require('electron');
  const r=await dialog.showMessageBox({type:'info',message:'仅能前置 '+label+'，无法定位具体对话。',buttons:['取消','前置应用'],cancelId:0,defaultId:0});
  return r.response===1;
 }};
async function route(t,io=local){
 const provider=t.provider, id=t.sessionId;
 if(!['claude','codex','agy','dsh','antigravity'].includes(provider))throw Error('缺少来源标识');
 let matches=[];
 if(provider!=='antigravity'&&uuid(id)){
   try{matches=await io.matches(provider,id)}catch{throw Error('Orca 归属查询失败，未切换')}
 }
 if(matches.length>1)throw Error('同一会话匹配多个 Orca 对话，未切换');
 const ensure=async b=>{if(!allowed.has(b)||!await io.running(b))throw Error('目标未运行或无法唯一确定，未切换')};
 const front=async(b,label)=>{await ensure(b);if(await io.confirm(label)){await io.activate(b);return 'app'}return 'cancel'};
 if(matches.length || t.kind==='orca' || t.bundle_id===ORCA){
   await ensure(ORCA);
   if(matches.length){
     try{await io.reveal(matches[0]);await io.activate(ORCA);return 'orca'}catch{}
   }
   return front(ORCA,'Orca');
 }
 if(provider==='antigravity')return front('com.google.antigravity','Antigravity');
 if(['agy','dsh'].includes(provider))throw Error('没有可核实的终端标签，请在原客户端回复');
 if(provider==='codex' && t.kind==='codex-desktop'){
  await ensure(DESKTOP);
  if(uuid(id)){await io.thread(id);return 'thread'}
  return front(DESKTOP,'Codex');
 }
 if(provider==='codex'&&t.kind==='codex-cli')t=await io.findCLI(t);
 const b=t.bundle_id||terminals[t.term_program];
 if(!b||!allowed.has(b)||b===DESKTOP)throw Error('没有可靠的客户端标识，未跳转');
 if(b==='com.anthropic.claudefordesktop'){
   if(provider!=='claude')throw Error('来源不匹配');
   return front(b,'Claude（请自行选择本地 Code 页）');
 }
 if(!t.tmux && tty(t.tty)&&['com.apple.Terminal','com.googlecode.iterm2'].includes(b)){
   await ensure(b);await io.selectTTY(b,t.tty);return 'tty';
 }
 return front(b,b===ORCA?'Orca':(Object.keys(terminals).find(k=>terminals[k]===b)||'终端'));
}
let busy=false;
function focusTerminal(t,cb=()=>{}){
 if(process.platform!=='darwin')return cb(Error('此平台暂不支持定位，请在原客户端回复。'));
 if(busy)return;
 busy=true;
 route(t).then(()=>cb(null),err=>cb(new Error(/^[\u4e00-\u9fa5]|^Orca /.test(err.message)?err.message:'定位失败。请确认应用运行、终端归属及自动化权限。'))).finally(()=>{busy=false});
}
module.exports={focusTerminal,route,findCLI,matchQuery};
