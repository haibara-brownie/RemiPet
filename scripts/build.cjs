'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {build,Arch,Platform}=require('electron-builder');
const {PNG}=require('pngjs');
const {sha,full}=require('./assets.cjs');
const pkg=require('../package.json'),root=path.resolve(__dirname,'..');
const args=process.argv.slice(2),portable=args[1]==='--zip';
if(portable)args.splice(1,1);
const [target,flag,input,...extra]=args;
if(!['mac','win','start'].includes(target)||flag!==undefined&&(flag!=='--input'||!input||extra.length))throw Error('mac | win | start [--zip] [--input external-directory]');
if(input&&process.env.GITHUB_ACTIONS)throw Error('Private inputs are local only');
const mac=target==='mac',kind=input?'full':'check';
const stage=path.join(root,'.build',kind+'-'+target),out=path.join(root,'dist',kind,target);
const index={};
function copy(key,data){
 const dst=path.join(stage,key);
 fs.mkdirSync(path.dirname(dst),{recursive:true});
 fs.writeFileSync(dst,data);
 if(/^(renderer|assets|vendor)\//.test(key))index[key]=sha(data);
}
function icon(size){
 const png=new PNG({width:size,height:size});
 for(let i=0;i<size*size;i++){
  const x=(i%size+.5)/size-.5,y=(Math.floor(i/size)+.5)/size-.5;
  const ring=Math.abs(Math.hypot(x,y)-.245)<.063;
  const dot=Math.hypot(x-.19,y+.17)<.116;
  const rgb=dot?[255,178,172]:ring?[255,255,255]:[101,78,174];
  png.data.set([...rgb,Math.pow(x,4)+Math.pow(y,4)<.044?255:0],i*4);
 }
 return PNG.sync.write(png);
}
async function main(){
 fs.rmSync(stage,{recursive:true,force:true});
 const source=file=>fs.readFileSync(path.join(root,file));
 const notices=['LICENSE','LICENSE-Live2D.md','THIRD-PARTY-NOTICES.md'];
 for(const key of ['main.js','preload.js',...notices])copy(key,source(key));
 for(const dir of ['backend','adapter/hook','adapter/backend','adapter/shared','shared','renderer']){
  for(const name of fs.readdirSync(path.join(root,dir))){
   if(!/\.(js|html|css)$/.test(name)&&!['PawTemplate.png','PawTemplate@2x.png','PawWin.png','PawWin16.png'].includes(name))continue;
   const file=dir+'/'+name;
   let bytes=source(file);
   if(!input&&name==='pet.html')bytes=bytes.toString().replace(/<!-- 加载顺序[\s\S]*?<\/body>/,'<script src="fixture.js"></script></body>');
   copy(file,bytes);
  }
 }
 if(input)full(root,input,copy);
 else{
  copy('renderer/fixture.js',source('scripts/fixture.js'));
  copy('verify-main.cjs',source('scripts/verify-main.cjs'));
 }
 const productName=input?'RemiPet':'RemiPet Check';
 copy('integrity.json',JSON.stringify(index,null,2));
 copy('package.json',JSON.stringify({name:pkg.name,version:pkg.version,description:pkg.description,author:pkg.author,license:pkg.license,productName,verification:!input,main:input?'main.js':'verify-main.cjs'}));
 if(target==='start'){
  const electron=require('electron');
  process.exitCode=cp.spawnSync(electron,[stage],{stdio:'inherit'}).status??1;return;
 }
 const file=path.join(stage,'icon.png');
 fs.writeFileSync(file,icon(1024));
 process.env.CSC_IDENTITY_AUTO_DISCOVERY='false';
 const config={
  compression:input?'normal':'store',appId:'com.browniehaibara.remipet.'+(input?'jelly':'check'),productName,icon:file,
  directories:{output:out},files:['**/*','!icon.png'],npmRebuild:false,electronVersion:pkg.devDependencies.electron,
  artifactName:(input?'RemiPet':'RemiPet-Check')+'-'+pkg.version+
   (portable?(mac?'-arm64.zip':'-win-x64.zip'):(mac?'-arm64.dmg':'-x64-Setup.exe')),
  dmg:{sign:false,writeUpdateInfo:false,contents:[
    {x:138,y:180,type:'file'},{x:402,y:180,type:'link',path:'/Applications'}
  ]},
  nsis:{oneClick:false,perMachine:false,allowElevation:false,packElevateHelper:false,allowToChangeInstallationDirectory:true,
   createDesktopShortcut:true,createStartMenuShortcut:true,runAfterFinish:false,
   deleteAppDataOnUninstall:false,differentialPackage:false,shortcutName:productName,uninstallDisplayName:productName},

  // electron-builder removes the distribution's notices from macOS output.
  afterExtract:async({appOutDir})=>{
   if(mac){
    copy('notices/Electron.txt',fs.readFileSync(path.join(appOutDir,'LICENSE')));
    copy('notices/LICENSES.chromium.html',fs.readFileSync(path.join(appOutDir,'LICENSES.chromium.html')));
   }
  },
  afterPack:async({appOutDir})=>{
   const {extractFile}=await import('@electron/asar');
   const archive=path.join(appOutDir,...(mac?[productName+'.app','Contents','Resources']:['resources']),'app.asar');
   for(const key of notices){
    if(!extractFile(archive,key).equals(source(key)))throw Error('Packaged notice mismatch: '+key);
   }
   if(JSON.parse(extractFile(archive,'package.json')).license!==pkg.license)throw Error('Packaged license mismatch');
  },
  mac:{identity:'-',category:'public.app-category.developer-tools',entitlements:path.join(root,'entitlements.plist'),
   extendInfo:{LSUIElement:true,NSAppleEventsUsageDescription:'仅当点击去回复时定位当前会话的终端或应用。'}},
  win:{signExecutable:false},
  electronFuses:{runAsNode:false,enableNodeOptionsEnvironmentVariable:false,enableNodeCliInspectArguments:false,onlyLoadAppFromAsar:true,enableEmbeddedAsarIntegrityValidation:true}
 };
 const platform=mac?Platform.MAC:Platform.WINDOWS;
 await build({projectDir:stage,config,targets:platform.createTarget([portable?'zip':mac?'dmg':'nsis'],mac?Arch.arm64:Arch.x64),publish:'never'});
 const artifact=path.join(out,config.artifactName);
 fs.writeFileSync(artifact+'.sha256',sha(fs.readFileSync(artifact))+'  '+path.basename(artifact)+'\n');
}
main().catch(e=>{console.error(e);process.exitCode=1});
