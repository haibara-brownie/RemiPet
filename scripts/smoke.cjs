'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const mac=process.platform==='darwin';
const executable=path.resolve(__dirname,'..','dist/check',mac?'mac/mac-arm64/RemiPet Check.app/Contents/MacOS/RemiPet Check':'win/win-unpacked/RemiPet Check.exe');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'remi-smoke-'));
try{
 const result=spawnSync(executable,['--smoke','--disable-background-networking','--user-data-dir='+dir],{
   env:{...process.env,HOME:dir,USERPROFILE:dir,CFFIXED_USER_HOME:dir,TEMP:dir,TMP:dir,TMPDIR:dir+path.sep},
   timeout:45000,stdio:'inherit'
 });
 const ready=fs.readdirSync(dir).some(f=>f.startsWith('remipet-check-')&&fs.existsSync(path.join(dir,f,'ok')));
 if(result.status!==0||!ready)throw result.error||Error('Fixture startup failed');
 console.log('Packaged verification window and preload ready on '+process.platform+' '+process.arch);
}finally{fs.rmSync(dir,{force:true,recursive:true,maxRetries:5})}
