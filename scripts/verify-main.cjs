'use strict';
// Only shipped in the no-model verification package.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const smoke=process.argv.includes('--smoke');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'remipet-check-'));
const mark=message=>fs.appendFileSync(path.join(temp,'progress'),message+'\n');
if(smoke){
 mark('main loaded');
 const fail=message=>{mark(String(message));app.exit(1)};
 // No interactive error dialogs on unattended native runners.
 process.on('uncaughtException',err=>fail(err.stack));
 process.on('unhandledRejection',fail);
 dialog.showErrorBox=(title,detail)=>fail(title+' '+detail);
 app.once('ready',()=>mark('ready'));
 setTimeout(()=>fail('window timeout'),30000).unref();
 app.on('browser-window-created',(_,win)=>{
  mark('window created');
  win.webContents.once('did-fail-load',(_,code)=>fail('page load '+code));
  win.webContents.once('render-process-gone',(_,detail)=>fail('renderer '+detail.reason));
  win.webContents.once('did-finish-load',async()=>{
   mark('page loaded');
   const ready=await win.webContents.executeJavaScript('document.body.innerText.includes("验证包") && !!window.remiAPI');
   if(!ready||BrowserWindow.getAllWindows().length!==1)return fail('fixture or preload missing');
   fs.writeFileSync(path.join(temp,'ok'),'ready');
   app.quit();
  });
 });
}
app.setPath('userData',temp);
fs.writeFileSync(path.join(temp,'config.json'),JSON.stringify({agents:{codex:true,claude:false},allHidden:smoke}));
require('./main');
