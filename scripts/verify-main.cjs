'use strict';
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'remipet-check-'));
app.setPath('userData',temp);
fs.writeFileSync(path.join(temp,'config.json'),JSON.stringify({agents:{codex:true,claude:false},allHidden:true}));
const smoke=process.argv.includes('--smoke');
if(smoke){
 const fail=()=>app.exit(1);
 setTimeout(fail,30000).unref();
 app.on('browser-window-created',(_,win)=>{
  win.webContents.once('did-fail-load',fail);
  win.webContents.once('did-finish-load',async()=>{
   const ready=await win.webContents.executeJavaScript('document.body.innerText.includes("验证包") && !!window.remiAPI');
   if(!ready)return fail();
   if(BrowserWindow.getAllWindows().length!==1)return fail();
   fs.writeFileSync(path.join(temp,'ok'),'ready');
   app.quit();
  });
 });
}else{
 fs.writeFileSync(path.join(temp,'config.json'),JSON.stringify({agents:{codex:true,claude:false}}));
}
require('./main');
