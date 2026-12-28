'use strict';
// Only shipped in the no-model verification package.
const {app,BrowserWindow,dialog}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const smoke=process.argv.includes('--smoke');
const visit=process.argv.find(x=>['--verify-first','--verify-return'].includes(x));
const temp=visit?path.join(os.tmpdir(),'remipet-check-onboarding'):fs.mkdtempSync(path.join(os.tmpdir(),'remipet-check-'));
if(visit){
 if(!process.env.GITHUB_ACTIONS||!path.basename(os.tmpdir()).startsWith('remi-smoke-'))app.exit(2);
 if(visit==='--verify-first')fs.mkdirSync(temp);
 const fail=()=>app.exit(1);
 const finish=()=>{
  if(fs.existsSync(path.join(temp,'config.json'))||fs.existsSync(path.join(temp,'usage'))||
   !fs.existsSync(path.join(temp,'welcome.json')))return fail();
  fs.writeFileSync(path.join(temp,visit.slice(2)),'ok');
  app.quit();
 };
 setTimeout(fail,25000).unref();
 if(visit==='--verify-first'){
  app.once('browser-window-created',(_,win)=>{
   if(fs.existsSync(path.join(temp,'welcome.json')))return fail();
   win.once('show',async()=>{
    const ok=await win.webContents.executeJavaScript(`!document.getElementById('session').hidden &&
     !document.getElementById('welcome').hidden && document.querySelectorAll('#clientRows .source input[type=checkbox]').length===10 &&
     ['codex','claude','agy','antigravity','dsh'].every(k=>['watch','window'].every(prefix=>
       document.getElementById(prefix+'-'+k)?.checked===false)) &&
     document.getElementById('agyReplySummary')?.checked===false &&
     !document.querySelector('#clientRows input:checked') && !document.querySelector('iframe')`);
    if(!ok||!win.isVisible()||BrowserWindow.getAllWindows().length!==1)return fail();
    win.close();finish();
   });
  });
 }else{
  app.on('browser-window-created',fail);
  app.once('ready',()=>setTimeout(finish,1300));
 }
}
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
if(!visit)fs.writeFileSync(path.join(temp,'config.json'),JSON.stringify({agents:{codex:true,claude:false},allHidden:smoke}));
require('./main');
