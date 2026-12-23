'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const mac=process.platform==='darwin';
const executable=process.argv[2]||path.resolve(__dirname,'..','dist/check',mac?'mac/mac-arm64/RemiPet Check.app/Contents/MacOS/RemiPet Check':'win/win-unpacked/RemiPet Check.exe');
if(path.basename(executable)!==(mac?'RemiPet Check':'RemiPet Check.exe'))throw Error('Verification package only');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'remi-smoke-'));
try{
 const log=path.join(dir,'electron.log');
 const options=['--smoke','--no-error-dialogs','--disable-background-networking','--user-data-dir='+dir,'--enable-logging=file','--log-file='+log];
 // Windows known folders must keep their normal OS paths. Only app and test data are redirected.
 const env={...process.env,TEMP:dir,TMP:dir,TMPDIR:dir+path.sep};
 if(mac)Object.assign(env,{HOME:dir,CFFIXED_USER_HOME:dir});
 const result=spawnSync(executable,options,{env,timeout:45000,stdio:'inherit'});
 const dirs=fs.readdirSync(dir).filter(f=>f.startsWith('remipet-check-'));
 const ready=dirs.some(f=>fs.existsSync(path.join(dir,f,'ok')));
 if(result.status!==0||!ready){
  for(const file of [...dirs.map(d=>path.join(dir,d,'progress')),log]){
   if(fs.existsSync(file))console.error(fs.readFileSync(file,'utf8').slice(-2200));
  }
  throw result.error||Error('Fixture startup failed: '+result.status);
 }
 if(process.env.GITHUB_ACTIONS){
  for(const visit of ['verify-first','verify-return']){
   const run=spawnSync(executable,['--'+visit,...options.slice(1)],{env,timeout:40000,stdio:'inherit'});
   if(run.status!==0||!fs.existsSync(path.join(dir,'remipet-check-onboarding',visit)))
    throw run.error||Error('Packaged '+visit+' failed');
   console.log('Packaged '+visit+' passed on '+process.platform);
  }
 }
 console.log('Packaged verification window and preload ready on '+process.platform+' '+process.arch);
}finally{fs.rmSync(dir,{force:true,recursive:true,maxRetries:5})}
