'use strict';
// Invoked by Antigravity, never a permission decision. Discard all prompt,
// model output, command parameters and tool results before writing a signal.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os');
function project(v,home=os.homedir()){
 const id=v.conversationId;
 if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)||v.rootConversationId&&v.rootConversationId!==id)return;
 let source=['agy','antigravity'].find(k=>v.transcriptPath===path.join(home,'.gemini',k==='agy'?'antigravity-cli':k,'brain',id,'.system_generated/logs/transcript.jsonl'));
 let scope;
 if(!source&&typeof v.transcriptPath==='string'){
  const dir=path.join(home,'Library/Application Support/Orca/agy-sessions');
  const part=path.relative(dir,v.transcriptPath).split(path.sep)[0];
  if(/^[0-9a-f]{32}$/i.test(part)&&v.transcriptPath===path.join(dir,part,'brain',id,'.system_generated/logs/transcript.jsonl')){
   source='agy';scope=part;
  }
 }
 if(!source)return;
 const name=v.toolCall?.name||'';
 let state;
 switch(v.hookEventName){
  case 'SessionStart':state='idle';break;
  case 'PreInvocation':state='thinking';break;
  case 'PreToolUse':state=/compact|summarize/i.test(name)?'compacting':'working';break;
  case 'PostToolUse':state='thinking';break;
  case 'Stop':state=v.terminationReason==='USER_CANCELED'?'idle':v.terminationReason==='ERROR'||/^MAX_/.test(v.terminationReason)?'error':v.fullyIdle===false?'thinking':'done';break;
  default:return;
 }
 const event={state};
 if(state==='working')event.tool_name=/run_command|write|edit|replace|shell|exec|patch|delete|create/i.test(name)?'Bash':'Read';
 const base=typeof v.cwd==='string'?path.basename(v.cwd):'';
 const cwd=/^[\p{L}\d_. -]{1,32}$/u.test(base)&&!/(?:token|password|secret|sk-)/i.test(base)?base:undefined;
 return {source,id,scope,begin:v.hookEventName==='PreInvocation',time:Date.now(),event,cwd};
}
if(require.main===module){
 let size=0,input=[];
 process.stdin.on('data',b=>{size+=b.length;if(size<=4194304)input.push(b)});
 process.stdin.on('end',()=>{
  try{
   if(size>4194304)return;
   const signal=project(JSON.parse(Buffer.concat(input).toString('utf8')));
   if(!signal)return;
   const dir=path.join(__dirname,signal.source);
   const at=fs.statSync(path.join(dir,'active')).mtimeMs;
   if(Date.now()-at>15000)return;
   signal.time+=performance.now()%1;
   const output=path.join(dir,Date.now()+'-'+crypto.randomBytes(6).toString('hex')+'.json');
   fs.writeFileSync(output+'.tmp',JSON.stringify(signal),{mode:0o600,flag:'wx'});
   fs.renameSync(output+'.tmp',output);
  }catch{}
 });
}
module.exports={project};
