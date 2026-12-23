'use strict';
// Only inspect known registrations. Never run a command supplied by a config.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {isDeepStrictEqual:equal}=require('util');
const windows=process.platform==='win32';
const nodes=windows?[process.env.ProgramFiles,process.env.LOCALAPPDATA&&path.join(process.env.LOCALAPPDATA,'Programs')].filter(Boolean).map(p=>path.join(p,'nodejs','node.exe')):['/opt/homebrew/bin/node','/usr/local/bin/node','/usr/bin/node'];
const files=['hook/remi-hook.js','backend/transport.js','backend/transcript.js','shared/states.js'];
const events=['SessionStart','SessionEnd','UserPromptSubmit','PreToolUse','PostToolUse','SubagentStop','Stop','StopFailure','Notification','PreCompact','PostCompact'];
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const labels={owned:'已安装',legacy:'已安装（兼容旧版）',none:'未安装',partial:'配置不完整',conflict:'配置冲突',disabled:'已禁用',unknown:'无法检测'};
function result(code,tip=''){
 return {code,label:labels[code],tip,installed:code==='owned'||code==='legacy',action:code==='owned'?'remove':code==='none'?'add':null};
}
const partial=()=>result('partial','请检查脚本、Node.js 和事件注册。');
const conflict=()=>result('conflict','请核对重复、修改过或由其他应用管理的配置。');
const disabled=()=>result('disabled','请先在客户端核对 Hook 开关。');
const unknown=()=>result('unknown','请检查配置格式和文件权限。');
function read(file){
 try{
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.size>4*1024*1024||(!windows&&st.uid!==process.getuid()))throw Error('unsafe');
  return fs.readFileSync(file,'utf8');
 }catch(e){if(e.code!=='ENOENT')throw e;return null}
}
function json(file){
 const raw=read(file);
 if(raw===null)return null;
 const cfg=JSON.parse(raw.replace(/^\uFEFF/,''));
 if(!object(cfg))throw Error('format');
 return cfg;
}
function executable(f){
 try{fs.accessSync(f,fs.constants.X_OK);return fs.statSync(f).isFile()}catch{return false}
}
const safe=f=>path.isAbsolute(f)&&!(/[\r\n"$\x60%!^&|<>]/.test(f))&&(windows||!f.includes('\\'));
const quote=f=>'"'+(windows?f.replaceAll('\\','/'):f)+'"';
function desired(node,base,port){
 const script=path.join(base,files[0]);
 if(!nodes.includes(node)||!safe(node)||!safe(script))throw Error('不支持此路径。');
 const groups=Object.fromEntries(events.map(k=>[k,{hooks:[{type:'command',command:quote(node)+' '+quote(script)+' '+k,timeout:5}]}]));
 groups.PermissionRequest={hooks:[{type:'http',url:'http://127.0.0.1:'+port+'/permission',timeout:600}]};
 return groups;
}
// Older registrations may explicitly use the empty (unfiltered) matcher.
function matchesGroup(row,want){
 return equal(row,want)||equal(row,{matcher:'',...want});
}
function inspectClaude(setup){
 try{
  const cfg=json(setup.cfg)||{},receipt=json(setup.receipt);
  if(cfg.disableAllHooks||cfg.hooksEnabled===false)return disabled();
  if('hooks' in cfg&&!object(cfg.hooks))return unknown();
  const seen=new Map();
  for(const [key,rows]of Object.entries(cfg.hooks||{})){
   if(!Array.isArray(rows))return unknown();
   for(const row of rows){
    if(!Array.isArray(row?.hooks))return unknown();
    for(const h of row.hooks){
     if(!h?.command?.includes('remi-hook.js')&&!/^http:\/\/127\.0\.0\.1:\d+\/permission$/.test(h?.url))continue;
     if(seen.has(key)||row.matcher||row.hooks.length!==1)return conflict();
     if(row.enabled===false||h.enabled===false||row.disabled||h.disabled)return disabled();
     seen.set(key,row);
    }
   }
  }
  if(!seen.size&&!receipt)return files.some(f=>read(path.join(setup.root,f))!==null)?conflict():result('none');
  const event=seen.get('SessionStart')?.hooks[0];
  if(!event)return partial();
  const m=event.command?.match(/^"([^"]+)" "([^"]+)" SessionStart$/);
  if(!m)return conflict();
  const node=path.normalize(m[1]),base=path.dirname(path.dirname(path.normalize(m[2])));
  if(!nodes.includes(node)||!['pet-hook','claude-adapter'].includes(path.basename(base)))return conflict();
  const ours=base===setup.root;
  if(ours!==!!receipt||receipt&&(receipt.port!==setup.port||receipt.node!==node||!Array.isArray(receipt.keys)))return conflict();
  if(!executable(node))return partial();
  const expected=desired(node,base,setup.port);
  for(const [key,want]of Object.entries(expected)){
   const row=seen.get(key);
   if(!row)return partial();
   if(ours?!matchesGroup(row,want):!equal(row.hooks,want.hooks))return conflict();
  }
  if(seen.size!==Object.keys(expected).length)return conflict();
  for(const file of files){
   const txt=read(path.join(base,file));
   if(!txt)return partial();
   const sum=hash(txt);
   const bundled=hash(fs.readFileSync(path.join(__dirname,'..','adapter',file)));
   const oldTransport=file==='backend/transport.js'&&sum==='a10cf6ad8062eea0b31064ca7f90319b22b18091d43fb8e1b4ae9271a82a49b6';
   const oldStates=file==='shared/states.js'&&sum==='216501b434aa976b586636db6630173e50a2591fc635864d55c32d02f030ab55';
   if(ours&&receipt.files?.[path.normalize(file)]!==sum||sum!==bundled&&!oldTransport&&!oldStates)return conflict();
  }
  return ours?result('owned','重新打开 Claude Code 会话后生效。'):result('legacy','可直接复用。请通过原安装方管理。');
 }catch{return unknown()}
}
function inspectGoogle(bridge,group){
 try{
  const cfg=json(bridge.file)||{},entry=cfg[group],script=read(bridge.fileJS);
  if(cfg.disableAllHooks||cfg.enabled===false||entry?.enabled===false||entry?.disabled)return disabled();
  if(Object.entries(cfg).some(([k,v])=>k!==group&&JSON.stringify(v).includes('google-signal.js')))return conflict();
  if(entry===undefined&&script===null)return result('none','可选。供 agy CLI 和 Antigravity 共用。');
  if(entry===undefined)return partial();
  if(!object(entry)||!entry.SessionStart&&Object.keys(entry).length===1&&'enabled' in entry)return conflict();
  if(Object.values(entry).some(items=>Array.isArray(items)&&items.some(h=>h?.disabled||h?.enabled===false||h?.hooks?.some(x=>x.disabled||x.enabled===false))))return disabled();
  if(!script)return partial();
  const old=hash(script)==='a1afc901b28bf6526f423a17b22c00adf2cd3dfffb539989252a4f3ea8c36253';
  if(!old&&script!==fs.readFileSync(path.join(__dirname,'google-signal.js'),'utf8'))return conflict();
  const expected=nodes.map(n=>[n,bridge.schema(n)]).find(([,s])=>equal(s,entry));
  if(!expected)return Object.keys(bridge.schema(nodes[0])).some(k=>!entry[k])?partial():conflict();
  return executable(expected[0])?result('owned',old?'旧版脚本可继续使用。若需更新，请先卸载再安装。':'agy CLI 与 Antigravity 共用，可补充即时事件。'):partial();
 }catch{return unknown()}
}
function guard(status,add){
 if(add&&status.code==='owned'||!add&&status.code==='none')return false;
 if(status.action!==(add?'add':'remove'))throw Error(status.label+'。'+status.tip);
 return true;
}
module.exports={matchesGroup,inspectClaude,inspectGoogle,desired,nodes,files,events,guard,executable,safe,quote,windows};
