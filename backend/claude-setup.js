'use strict';
// Install a user-owned adapter, independent of any .app path. Never copy the
// user's settings to a backup: only the template of the added entries is kept.
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const {inspectClaude,nodes,files,guard,desired:commands,executable,windows}=require('./hook-status');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
function plain(p){
 const s=fs.lstatSync(p);
 if(!s.isFile()||!windows&&s.uid!==process.getuid())throw Error('不支持链接或其他用户的配置。');
 return fs.readFileSync(p,'utf8');
}
const encode=o=>JSON.stringify(o,null,2)+'\n';
function replace(p,txt,old){
 const tmp=p+'.'+crypto.randomBytes(10).toString('hex');
 try{
  fs.writeFileSync(tmp,txt,{mode:0o600,flag:'wx'});
  if((fs.existsSync(p)?plain(p):null)!==old)throw Error('配置已被其他程序修改，请重试。');
  fs.renameSync(tmp,p);
 }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
class ClaudeSetup{
 constructor(data,home=os.homedir(),port=41560){
  this.root=path.join(data,'claude-adapter');this.port=port;
  this.cfg=path.join(home,'.claude','settings.json');this.receipt=path.join(this.root,'installed.json');
 }
 status(){return inspectClaude(this)}
 get installed(){return this.status().installed}
 change(add){
  if(!guard(this.status(),add))return;
  const base=this.root,file=this.cfg;
  if(fs.existsSync(base)&&!fs.lstatSync(base).isDirectory())throw Error('适配器路径不安全。');
  const raw=fs.existsSync(file)?plain(file):null;
  const cfg=raw?.trim()?JSON.parse(raw.replace(/^\uFEFF/,'')):{};
  const valid=x=>x&&typeof x==='object'&&!Array.isArray(x);
  if(!valid(cfg)||('hooks' in cfg&&!valid(cfg.hooks)))throw Error('配置格式不支持。');
  const prior=fs.existsSync(this.receipt)?JSON.parse(plain(this.receipt)):null;
  const hooks=cfg.hooks||{};
  const node=prior?.node||nodes.find(executable);
  if(!node)throw Error('未找到 Node.js，请先安装。');
  const script=path.join(base,files[0]);
  const desired=commands(node,base,this.port);
  const receipt=prior||{node,port:this.port,created:raw===null,hooksAdded:!cfg.hooks,keys:Object.keys(desired).filter(k=>!(k in hooks))};
  if(receipt.port!==this.port)throw Error('端口不匹配。');
  for(const [event,want]of Object.entries(desired)){
   const rows=hooks[event]??[];
   if(!Array.isArray(rows))throw Error('现有事件组格式不支持。');
   const mine=rows.filter(g=>require('util').isDeepStrictEqual(g,want));
   if(mine.length>1||(!prior&&mine.length))throw Error('存在未归属的旧版 Hook，未改写。');
   if(add&&rows.some(g=>g!==mine[0]&&g?.hooks?.some(h=>h.command?.includes('remi-hook.js')||/^http:\/\/127\.0\.0\.1:4156[0-4]\/permission$/.test(h.url))))
    throw Error('发现旧版 RemiPet Hook，可直接复用或先通过旧版卸载。');
   if(!add&&!mine.length&&rows.some(g=>g?.hooks?.some(h=>h.command?.includes(script)||h.url===desired.PermissionRequest.hooks[0].url)))throw Error('本版事件组已手动修改，未卸载。');
   if(add&&!mine.length)hooks[event]=rows.concat([want]);
   if(!add&&mine.length){
    hooks[event]=rows.filter(g=>g!==mine[0]);
    if(!hooks[event].length&&receipt.keys.includes(event))delete hooks[event];
   }
  }
  if(!add&&receipt.hooksAdded&&!Object.keys(hooks).length)delete cfg.hooks;else cfg.hooks=hooks;
  const assets=files.map(k=>[path.join(base,k),fs.readFileSync(path.join(__dirname,'..','adapter',k),'utf8')]);
  for(const [p,txt]of assets){
   if(fs.existsSync(p)&&(!prior||hash(plain(p))!==receipt.files?.[path.relative(base,p)]))throw Error('适配器文件已修改，未覆盖。');
  }
  if(add){
   const created=[];
   try{
    const sums={};for(const [p,txt]of assets){
     fs.mkdirSync(path.dirname(p),{recursive:true,mode:0o700});
     if(!fs.existsSync(p)){replace(p,txt,null);created.push(p)}
     else if(plain(p)!==txt)throw Error('请先卸载旧版适配器。');
     sums[path.relative(base,p)]=hash(txt);
    }
    if(!prior){replace(this.receipt,encode({...receipt,files:sums}),null);created.push(this.receipt)}
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    if(!prior||JSON.stringify(JSON.parse(raw?.trim()||'{}'))!==JSON.stringify(cfg))replace(file,encode(cfg),raw);
   }catch(e){for(const p of created.reverse())try{fs.unlinkSync(p)}catch{}throw e}
  }else{
   if(raw!==null){
    if(receipt.created&&!Object.keys(cfg).length&&plain(file)===raw)fs.unlinkSync(file);
    else replace(file,encode(cfg),raw);
   }
   for(const [p] of assets)if(fs.existsSync(p))fs.unlinkSync(p);
   fs.unlinkSync(this.receipt);
   for(const p of [...new Set(assets.map(([p])=>path.dirname(p))),base])try{fs.rmdirSync(p)}catch{}
  }
 }
}
module.exports={ClaudeSetup};
