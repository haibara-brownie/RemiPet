const fs=require('fs'),os=require('os'),path=require('path'),assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'remi-mirror-'));
process.on('exit',()=>fs.rmSync(tmp,{recursive:true,force:true}));
process.env.HOME=process.env.USERPROFILE=tmp;
const sid='12000000-1200-4300-8700-123456789000',t=new Date().toISOString();
const file=k=>path.join(tmp,'.gemini',k==='agy'?'antigravity-cli':'antigravity','brain',sid,'.system_generated/logs/transcript.jsonl');
const row=(i,n)=>JSON.stringify({type:'PLANNER_RESPONSE',step_index:i,created_at:t,input_tokens:n,output_tokens:20})+'\n';
async function run(k){
 const {Core}=require('../'+k+'/backend/core'),{Work}=require('../'+k+'/backend/work');
 const rt={};const w=new Work({data:tmp,rt,notify(){},blocked(){},reset(){},bridge:{drain(){},release(){}}});
 for(const client of ['agy','antigravity']){
  const f=file(client);fs.mkdirSync(path.dirname(f),{recursive:true});
  fs.writeFileSync(f,row(1,210)+(client==='antigravity'?row(2,320):row(3,415)));
  rt[client]={core:new Core(client)};await w.connect(client);
  while(w.feeds.get(client).busy)await new Promise(r=>setTimeout(r,15));
 }
 assert.equal(w.summary('agy').usage,665);assert.equal(w.summary('antigravity').usage,340);
 for(const f of w.feeds.values())await f.scan(true);
 assert.equal(w.summary('agy').usage+w.summary('antigravity').usage,1005);
 w.disconnect('agy');assert.equal(w.summary('antigravity').usage,340);w.stop();
 for(const r of Object.values(rt))r.core.dispose();
 console.log(k,'PASS duplicate mirrored step excluded, independent distinct steps retained');
}
(async()=>{await run('.')})().catch(e=>{console.error(e);process.exitCode=1});
