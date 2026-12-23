'use strict';
const fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {inspectGoogle,nodes,guard,executable,windows,safe,quote}=require('./hook-status');
const group='remipet-jelly-work-v1';
const read=f=>fs.readFileSync(f,'utf8');
function replace(file,content,old){
 const tmp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
 try{
  fs.writeFileSync(tmp,content,{flag:'wx',mode:0o600});
  if((fs.existsSync(file)?read(file):null)!==old)throw Error('changed');
  fs.renameSync(tmp,file);
 }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}
class Bridge{
 constructor(data,home=os.homedir()){
  this.file=path.join(home,'.gemini/config/hooks.json');
  this.dir=path.join(data,'local-events');
  this.fileJS=path.join(this.dir,'google-signal.js');
 }
 status(){return inspectGoogle(this,group)}
 get installed(){return this.status().installed}
 schema(node=nodes.find(executable)){
  if(!node)throw Error('需要本机 Node.js');
  if(windows&&(!safe(node)||!safe(this.fileJS)))throw Error('不支持此路径');
  const command=windows?quote(node)+' '+quote(this.fileJS):node+" '"+this.fileJS.replaceAll("'","'\\''")+"'";
  const handler={type:'command',command,timeout:3};
  return {SessionStart:[handler],PreInvocation:[handler],PreToolUse:[{matcher:'*',hooks:[handler]}],PostToolUse:[{matcher:'*',hooks:[handler]}],Stop:[handler]};
 }
 change(add){
  if(!guard(this.status(),add))return;
  const {file,dir,fileJS}=this;
  const existing=fs.existsSync(file);
  if(existing&&(!fs.lstatSync(file).isFile()||!windows&&fs.statSync(file).uid!==process.getuid()))throw Error('不支持链接或其他用户的配置');
  const old=existing?read(file):null;
  const config=old===null?{}:JSON.parse(old);
  if(!config||Array.isArray(config)||typeof config!=='object')throw Error('格式不支持');
  const schema=this.schema();
  const original=add?null:read(fileJS);
  if(!add&&this.status().code!=='owned')throw Error('配置已修改，请重试');
  if(Object.hasOwn(config,group)&&JSON.stringify(config[group])!==JSON.stringify(schema))throw Error('同名组已被修改，请手动核对');
  if(add){
   fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
   fs.mkdirSync(dir,{recursive:true,mode:0o700});
   const script=read(path.join(__dirname,'google-signal.js'));
   if(fs.existsSync(fileJS)&&read(fileJS)!==script)throw Error('已有脚本内容不同，请先卸载旧版');
   const created=!fs.existsSync(fileJS);
   if(created)replace(fileJS,script,null);
   try{
    if(!config[group]){config[group]=schema;replace(file,JSON.stringify(config,null,2)+'\n',old)}
   }catch(e){if(created)fs.unlinkSync(fileJS);throw e}
  }else{
   if(config[group]){delete config[group];replace(file,JSON.stringify(config,null,2)+'\n',old)}
   if(fs.existsSync(fileJS)&&read(fileJS)===original)fs.unlinkSync(fileJS);
  }
 }
 async drain(feed){
  if(!fs.existsSync(this.fileJS)||feed.stopped)return;
  const dir=path.join(this.dir,feed.key),lease=path.join(dir,'active');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(!feed.pulse||Date.now()-feed.pulse>5000){
    fs.writeFileSync(lease,'',{mode:0o600});feed.pulse=Date.now();
  }
  const rows=[];
  for(const name of await fs.promises.readdir(dir)){
   if(feed.stopped)return;
   if(!/^\d{13}-[a-f0-9]{12}\.json$/.test(name))continue;
   const f=path.join(dir,name);
   try{
    const st=await fs.promises.lstat(f);if(!st.isFile()||st.size>1024)continue;
    const row=JSON.parse(await fs.promises.readFile(f,'utf8'));
    if(['idle','thinking','compacting','working','done','error'].includes(row?.event?.state))rows.push(row);
    await fs.promises.unlink(f)
   }catch{}
  }
  for(const row of rows.sort((a,b)=>a.time-b.time))feed.signal(row);
 }
 release(key){
  if(key==='dsh')return;
  try{fs.unlinkSync(path.join(this.dir,key,'active'))}catch{}
 }
}
module.exports={Bridge,group};
