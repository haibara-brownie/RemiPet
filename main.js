'use strict';

// RemiPet 主进程。首次启动不接入，按用户保存的选择恢复各来源。

const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen } = require('electron');
const fs = require('fs');

const path = require('path');

const { Core } = require('./backend/core');
const { createPermissions } = require('./backend/permission');
const { CodexWatcher } = require('./backend/codex-watch');
const S = require('./shared/states');
const {Work,legacyLayout,keys,names}=require('./backend/work');
const {dialog}=require('electron');
app.setName('RemiPet');
const base=process.platform==='win32'?app.getPath('appData'):path.join(require('os').homedir(),'Library','Application Support');
const verification=require('./package.json').verification===true;
if(!verification)app.setPath('userData',path.join(base,'RemiPet Jelly'));
const data=app.getPath('userData');
const CONFIG_PATH=path.join(data,'config.json');
const onboarding=require('./backend/onboarding');
const {session}=require('electron');
let menu, pointerTimer;
let work;
function explain(message) {
  dialog.showMessageBox({type:'warning',message,buttons:['关闭']});
}
function requests(){
 const c=loadConfig().connections;
 return Object.fromEntries(keys.map(k=>[k,c?.[k]===true]));
}
function ensureCore(k){
 const rt=runtime[k]??={win:null,ready:false,core:null};
 if(!rt.core){
  rt.core=new Core(k);
  rt.core.on('update',()=>pushRealState(k));
  if(k==='claude')rt.core.on('session-end',id=>permissions.sweepSession(id));
 }
 return rt;
}
function checkClient(k){
 const home=require('os').homedir();
 const bins=['/opt/homebrew/bin','/usr/local/bin',path.join(home,'.local/bin'),...String(process.env.PATH||'').split(path.delimiter).filter(path.isAbsolute)];
 const exists=file=>{try{fs.accessSync(file,fs.constants.X_OK);return true}catch{return false}};
 const apps={codex:['ChatGPT','Codex'],antigravity:['Antigravity'],claude:['Claude']};
 if(process.platform==='win32'){
  for(const base of [process.env.LOCALAPPDATA,process.env.ProgramFiles,process.env.APPDATA].filter(Boolean))
   bins.push(base,path.join(base,'npm'),path.join(base,'Programs','Antigravity'),path.join(base,'Programs','Antigravity','bin'));
  const cmd=k==='antigravity'?'Antigravity':k;
  if(!bins.some(dir=>['.exe','.cmd','.bat'].some(ext=>exists(path.join(dir,cmd+ext))))){
   const folders={codex:['.codex','sessions'],claude:['.claude','projects'],dsh:['.dsh','sessions'],agy:['.gemini','antigravity-cli','brain'],antigravity:['.gemini','antigravity','brain']};
   if(!fs.existsSync(path.join(home,...folders[k])))return '未发现客户端或会话目录，请检查安装和 PATH。';
  }
  return '';
 }
 const found=(apps[k]||[]).some(name=>['/Applications',path.join(home,'Applications')].some(dir=>exists(path.join(dir,name+'.app','Contents/MacOS',name))));
 if(!found&&(k==='antigravity'||!bins.some(dir=>exists(path.join(dir,k)))))return '未找到客户端，请先安装或检查程序路径。';
 const dir=k==='codex'?(process.env.REMI_CODEX_DIR||path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'sessions')):k==='claude'?path.join(home,'.claude/projects'):k==='dsh'?path.join(process.env.DSH_HOME||path.join(home,'.dsh'),'sessions'):path.join(home,'.gemini',k==='agy'?'antigravity-cli':'antigravity','brain');
 try{fs.accessSync(dir,fs.constants.R_OK|fs.constants.X_OK)}catch(e){if(e.code!=='ENOENT')return '不能读取本机活动目录，请检查权限。'}
 return '';
}
async function changeClient(k,on,restore=false){
 if(verification)return explain('验证包不接入客户端。');
 if(!keys.includes(k)||typeof on!=='boolean')throw Error('invalid');
 if(work.pending&&k==='claude')return;
 if(on&&demoAgent){explain('请先结束动作演示。');buildTray();return}
 const wanted=requests();
 if(!restore&&on&&!wanted[k]){
  const note=k==='claude'?'使用现有 Claude Hook 和本机用量，监听 127.0.0.1:41560。请先退出其他 RemiPet。可见窗口可显示审批卡。':k==='codex'?'只读跟踪本机 Codex 新事件和用量。回复摘要可能出现在桌面。':'读取该来源的本地事件和会话元数据，不查询订阅额度，不会自动安装 Hook。';
  if(dialog.showMessageBoxSync({type:'question',buttons:['取消','接入并记住'],defaultId:0,cancelId:0,
   message:'接入 '+names[k]+'？',detail:note+' 下次启动自动恢复，关闭该开关后停止。'})!==1){buildTray();return}
 }
 if(!restore&&wanted[k]!==on&&!saveConfig({agents:{...loadConfig().agents,...agentsCfg()},connections:{...(loadConfig().connections||{}),[k]:on}})){buildTray();return}
 if(!on){delete work.errors[k];work.disconnect(k);return}
 if(work.enabled(k))return;
 const issue=checkClient(k);
 if(issue){work.errors[k]=issue;buildTray();return}
 ensureCore(k);await work.connect(k);
}
function stopAll(){
 if(!saveConfig({connections:{...(loadConfig().connections||{}),...Object.fromEntries(keys.map(k=>[k,false]))}}))return;
 work.stop();
}
function resetInputs(k,connected){
 if(k==='codex'){
   for(const t of codexWatcher.waitTimers.values())clearTimeout(t);
   codexWatcher.waitTimers.clear();
 }
 const rt=runtime[k];
 if(!rt?.core)return;
 rt.core.selectedId=null;rt.core.sessions.clear();rt.core.lastActivityMs=Date.now();rt.core.lastEmitted=null;
 if(connected)rt.core.recompute();
 else if(rt.win)rt.core.handleEvent({state:'idle',event:'SessionStart',session_id:'sample'});
 else if(!AGENTS.includes(k)){rt.core.dispose();delete runtime[k]}
}
function configureClaude(add){
 if(work.enabled('claude')||work.pending)return;
 const choice=dialog.showMessageBoxSync({type:'question',buttons:['取消',add?'安装':'卸载'],defaultId:0,cancelId:0,
  message:add?'安装 Claude Code 本地 Hook？':'移除本应用安装的 Claude Hook？',
  detail:add?'将适配脚本写入本版应用支持目录，并在 ~/.claude/settings.json 追加本机命令与 41560 审批地址。新开的 Claude Code 会话生效。原有其他 Hook 不改动。':'仅删除本版安装且未被修改的命令、地址与适配脚本，保留其他配置。'});
 if(choice!==1)return;
 try{claudeSetup.change(add);buildTray()}catch(e){
  explain(/^[\u4e00-\u9fa5]/.test(e.message)?e.message:'无法安全修改 Claude 设置，请检查 JSON 格式和文件权限。');throw Error('setup failed')
 }
}
function importLayout() {
  if(verification)return;
  if(work.mode!=='demo')return;
  if(demoAgent){explain('请先在菜单中结束演示。');return}
  try {
    const cfg=legacyLayout(SIZE_PRESETS.map(([,s])=>s));
    if(dialog.showMessageBoxSync({message:'将 Spine 的尺寸和位置复制到本版？',
        detail:'覆盖本版已保存的对应位置和尺寸，保留两只宠物的显示开关。不会修改 Spine。',buttons:['取消','复制'],defaultId:0,cancelId:0})!==1)return;
    if(!saveConfig({...cfg,pets:{...loadConfig().pets,...cfg.pets}}))return;
    for(const agent of agentsNow()) {
      const win=runtime[agent].win;
      if(!win)continue;
      const pos=savedPosition(agent)||defaultPosition(agent);
      const {w,h}=winSize();
      win.setBounds(frame(pos.x,pos.y,w,h));
      pushRealState(agent);
    }
    buildTray();
  } catch {explain('无法读取原版布局，保留现有设置。')}
}
const BASE_W = 260;
const BASE_H = 340;
const SIZE_PRESETS = [['小', 0.5], ['中', 0.65], ['大', 0.85], ['特大', 1.0]];
const DEFAULT_SCALE = 0.65;
const AGENTS = ['claude', 'codex'];

// 每只宠一份运行时:core 常驻,win 随勾选生灭
const runtime = {
  claude: { core: null, win: null, ready: false },
  codex: { core: null, win: null, ready: false },
};
let tray = null;
let permissions = null;

let codexWatcher = null;

let advanceDemo;
let demoAgent = null; // 演示进行中的宠(演示期间屏蔽它的真实事件)

const {ids:extraKeys}=require('./backend/clients');
const {Bridge}=require('./backend/google-bridge');
const {ClaudeSetup}=require('./backend/claude-setup');
const bridge=new Bridge(data),claudeSetup=new ClaudeSetup(data);
const agentsNow=()=>keys.filter(k=>runtime[k]);
let quitting=false;
function configureBridge(add){
 const text=add?'安装可选的 Google 本地事件 Hook？':'移除 RemiPet 的 Google 本地事件 Hook？';
 const detail=add?'会将一个独立命令组加入 ~/.gemini/config/hooks.json，供 agy CLI 和 Antigravity 共用。客户端执行本地 Node 脚本，只有已开启的来源保留短暂的状态信号。不会更改审批或查询额度。可随时卸载。':'只删除本版的命令组和专用脚本。其他 Hook 保留，日志读取可继续使用。';
 if(dialog.showMessageBoxSync({type:'question',message:text,detail,buttons:['取消',add?'安装':'卸载'],cancelId:0,defaultId:0})!==1)return;
 try{
   bridge.change(add);
   for(const [key,feed] of work.feeds){
    if(add)feed.scan(true);
    else{bridge.release(key);feed.live.clear()}
   }
   buildTray();
 }catch{explain('未完成。请核对 Node.js、Hooks 文件格式和同名组。不会覆盖其他组。');throw Error('hook change failed')}
}

function loadConfig() {
  try {
    const cfg=JSON.parse(fs.readFileSync(CONFIG_PATH,'utf8'));
    return cfg && typeof cfg==='object' && !Array.isArray(cfg) ? cfg : {};
  } catch { return {}; }
}

let configFailed=false;
function saveConfig(patch) {
  const tmp=CONFIG_PATH+'.'+process.pid+'.tmp';
  try {
    fs.mkdirSync(data,{recursive:true});
    const old=fs.existsSync(CONFIG_PATH)?JSON.parse(fs.readFileSync(CONFIG_PATH,'utf8')):{agents:agentsCfg()};
    if(!old||typeof old!=='object'||Array.isArray(old))throw Error('invalid');
    fs.writeFileSync(tmp,JSON.stringify({...old,...patch},null,2),{mode:0o600,flag:'wx'});
    fs.renameSync(tmp,CONFIG_PATH);return true;
  } catch {
    try{fs.unlinkSync(tmp)}catch{}
    if(!configFailed)explain('设置保存失败，请检查配置格式和目录权限。原配置已保留。');
    configFailed=true;return false;
  }
}
function agentsCfg() {
  const cfg=loadConfig(),a=cfg.agents||{};
  return Object.fromEntries(keys.map(k=>[k,a[k]===true||(a[k]===undefined&&AGENTS.includes(k)&&!cfg.connections&&Object.keys(cfg).length>0)]));
}

// Saved positions and presets always refer to the unpadded logical body.
const margin=w=>Math.round(w*.30);
const inset=outer=>(outer-Math.round(outer/1.6))/2;
function frame(x,y,w,h){
  const p=margin(w);
  return {x:x-p,y:y-p,width:w+2*p,height:h+2*p};
}
function winSize() {
  const cfg = loadConfig();
  const scale = typeof cfg.scale === 'number' ? cfg.scale : DEFAULT_SCALE;
  return { w: Math.round(BASE_W * scale), h: Math.round(BASE_H * scale), scale };
}

function defaultPosition(agent) {
  const { workArea } = screen.getPrimaryDisplay();
  const { w, h } = winSize();
  // Claude 在右下角,Codex 排它左边
  const slot=extraKeys.includes(agent)?extraKeys.indexOf(agent)+2:agent==='codex'?1:0;
  const cols=Math.max(1,Math.floor((workArea.width-24)/(w+12)));
  const x=workArea.x+workArea.width-w-24-(slot%cols)*(w+12);
  return { x, y: workArea.y + workArea.height - h - 8 - Math.floor(slot/cols)*(h+4) };
}

function savedPosition(agent) {
  const cfg = loadConfig();
  const p = (cfg.pets && cfg.pets[agent]) || (agent === 'claude' ? cfg : {}); // 旧配置顶层 x/y 归 claude
  return Number.isInteger(p.x) && Number.isInteger(p.y) ? { x: p.x, y: p.y } : null;
}

function savePetPos(agent, x, y) {
  saveConfig({ pets: { ...(loadConfig().pets || {}), [agent]: { x, y } } });
}

// 渲染层报来内容高度 → 调整窗口:底边固定,向上生长/回缩
function applyContentSize(agent, bubbleH, actionsH) {
  const rt = runtime[agent];
  const win = rt.win;
  if (!win || win.isDestroyed()) return;
  const { w, h: baseH } = winSize();
  const extraMax = Math.round(baseH * 0.85); // 兜底上限,超长内容靠气泡内层渐隐裁切
  const extra = Math.max(0, Math.min(extraMax, Math.ceil((bubbleH || 0) + (actionsH || 0))));
  const [x, y] = win.getPosition();
  const [curW, curH] = win.getSize();
  const bottom = y + curH - inset(curW);
  // 头顶空间不够就少长(顶出屏幕会被系统钳制 y,把底边越顶越低),气泡靠渐隐兜底
  const waTop = screen.getDisplayMatching(win.getBounds()).workArea.y;
  const newH = Math.min(baseH + extra, Math.max(baseH, bottom - waTop - margin(w)));
  // 按实际窗口高度处理气泡。
  if(curW===w+2*margin(w)&&curH===newH+2*margin(w))return;
  win.setBounds(frame(x+inset(curW),bottom-newH,w,newH));
}

// 完整演示:依次展示所有状态和气泡(带序号标签),期间屏蔽该宠的真实事件
const DEMO_STEPS = [
  { state: 'idle', animation: 'idle', bubble: '【1/15 打招呼】哦?你来了', ms: 6000 },
  { state: 'thinking', animation: 'think', bubble: '【2/15 思考】唔姆…怎么写比较好', ms: 6000 },
  { state: 'working', animation: 'read', bubble: '【3/15 翻文件】唔姆…在翻文件', ms: 5000 },
  { state: 'working', animation: 'write', bubble: '【4/15 敲命令】唰唰唰…在敲命令', ms: 5000 },
  { state: 'waiting', animation: 'wait', bubble: '【5/15 一键批准】蕾米想用 Bash,点下面按钮!', tone: 'warn', permission: { id: 'demo', toolName: 'Bash', count: 1 }, ms: 8000 },
  { state: 'waiting', animation: 'wait', bubble: '【6/15 等回话】蕾米在等你回话哦~', canFocus: true, ms: 6000 },
  { state: 'thinking', animation: 'happy', bubble: '【7/15 被夸奖】嘿嘿…被夸了☆', ms: 5000 },
  { state: 'compacting', animation: 'read', bubble: '【8/15 压缩上下文】整理一下记忆…', ms: 5000 },
  { state: 'working', animation: 'read', bubble: '【9/15 上下文预警】唔姆…在翻文件\n(上下文已用 82%)', tone: 'warn', ms: 6000 },
  { state: 'working', animation: 'think', bubble: '【10/15 召唤小弟】召唤了小弟干活!', ms: 5000 },
  { state: 'done', animation: 'done', bubble: '【11/15 完工+摘要】写完了!快来验收~\n「已修复登录页的报错,检查通过」', ms: 8000 },
  { state: 'error', animation: 'error', bubble: '【12/15 出错】呜哇,出错了…(限流了)', tone: 'error', ms: 6000 },
  { state:"thinking", animation:"shy", bubble:"【13/15 道谢】谢谢你呀", ms:3900 },
  { state:"thinking", animation:"sad", bubble:"【14/15 委屈】呜…", ms:3900 },
  { state: 'sleeping', animation: 'sleep', bubble: '【15/15 睡觉】(平时无气泡)', ms: 5000 },
];

function demoTarget() {
  return runtime.claude.win ? 'claude' : (runtime.codex.win ? 'codex' : null);
}

async function runDemo() {
  if (demoAgent || work.mode!=='demo') return;
  const agent = demoTarget();
  if (!agent) return;
  demoAgent = agent;
  for (const step of DEMO_STEPS) {
    const rt = runtime[agent];
    if (!rt.win || rt.win.isDestroyed()) break;
    pushUpdate(agent, { tone: 'info', ...step });
    const cancel=await new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(false),step.ms);
      advanceDemo=(stop=false)=>{clearTimeout(timer); resolve(stop)};
    });
    advanceDemo=null;
    if(cancel)break;
  }
  demoAgent = null;
  pushRealState(agent);
}

function pushUpdate(agent, u) {
  const rt = runtime[agent];
  if (rt.win && !rt.win.isDestroyed() && rt.ready) {
    const {terminal,...view}=u;
    const target=u.permission?.id || terminal?.sessionId || '';
    rt.focusTarget=target;
    rt.win.webContents.send('remi:update',{...view,focusTarget:target});
  }
}

// 真实状态:claude = core 全局态 + 悬着的权限卡片(卡片优先);codex = 纯 core 全局态
function buildRealState(agent) {
  const g = runtime[agent].core.global();
  if(agent==='agy')work?.feeds.get(agent)?.preview.display(g,winSize().w);
  if (agent === 'claude') {
    const card = permissions.first();
    if (card) {
      return {
        ...g,
        state: 'waiting',
        animation: 'wait',
        bubble: `蕾米想用 ${card.toolName}${card.count > 1 ? `(还有 ${card.count - 1} 个在排队)` : ''},批不批?`
          + (card.cwd ? `\n[${path.basename(card.cwd)}]` : ''),
        tone: 'warn',
        permission: { id: card.id, toolName: card.toolName, count: card.count },
        canFocus: !!(runtime.claude.core.sessions.get(card.sessionId)?.terminal),
      };
    }
  }
  return { ...g, canFocus: !!g.terminal && (g.state === 'waiting' || g.state === 'done'), permission: null };
}

function pushRealState(agent) {
  if (agent !== demoAgent) pushUpdate(agent, buildRealState(agent));
}

let settingsWindow=null,quickMenu=null,settingsReady=null,welcoming=false;
const defaults=Object.freeze({tap:100,stretch:100,speed:100,ring:100});
const limits=require('./renderer/limits');
const configPath=path.join(__dirname,'renderer/settings.html');
const action=label=>menu.items.find(item=>item.label===label);
function feelValues(){
 const f=loadConfig().feel||{};
 return Object.fromEntries(Object.keys(defaults).map(k=>[k,Number.isInteger(f[k])&&f[k]>=limits[k][0]&&f[k]<=limits[k][1]?f[k]:100]));
}
function nameplatePrefs(){
 const cfg=loadConfig();
 return {all:cfg.showNametags!==false,each:Object.fromEntries(keys.map(k=>[k,cfg.nametags?.[k]!==false]))};
}
function hasNameplate(key,p=nameplatePrefs()){return p.all && p.each[key]}
function setNameplate(key,on){
 const patch=key==='all'?{showNametags:on}:{nametags:{...loadConfig().nametags,[key]:on}};
 if(!saveConfig(patch))throw Error('save');
 const prefs=nameplatePrefs();
 for(const k of agentsNow()){
  const win=runtime[k]?.win;
  if(win&&!win.isDestroyed())win.webContents.send('pet:nametag',hasNameplate(k,prefs));
 }
 publishSettings();
}
function preferences(){
 const enabled=agentsCfg(),visible=agentsNow().some(k=>runtime[k].win?.isVisible());
 const wanted=requests();
 return {nametags:nameplatePrefs(),agyReplySummary:work.agyReplySummary,welcome:welcoming,clients:keys.map(k=>({...work.summary(k),wanted:wanted[k]})),hooks:verification?{claude:{label:'验证包'},google:{label:'验证包'}}:{claude:claudeSetup.status(),google:bridge.status()},feel:feelValues(),enabled,visible,mode:work.mode,status:menu.items[0].label,
  scale:winSize().scale,
  scenarios:Object.keys(scenarios),sizes:SIZE_PRESETS,models:null
 };
}
function publishSettings(){
 if(settingsWindow&&!settingsWindow.isDestroyed()&&!settingsWindow.webContents.isLoadingMainFrame())
   settingsWindow.webContents.send('prefs:update',preferences());
}
function saveFeel(update){
 const next={...feelValues(),...update};
 if(!saveConfig({feel:{...(loadConfig().feel||{}),...next}}))throw Error('save');
 for(const a of agentsNow())runtime[a].win?.webContents.send('pet:feel',next);
}
function localShortcut(win){
 win.webContents.on('before-input-event',(e,key)=>{
   if(key.type==='keyDown'&&(process.platform==='darwin'?key.meta&&!key.control:key.control&&!key.meta)&&!key.shift&&!key.alt&&key.key===','){
     e.preventDefault();openSettings();
   }
 });
}
function openSettings(){
 if(settingsWindow&&!settingsWindow.isDestroyed()){
   if(settingsWindow.isMinimized())settingsWindow.restore();
   if(settingsReady)return;
   settingsWindow.show();settingsWindow.focus();return;
 }
 welcoming=onboarding.needsWelcome(data);
 const panel=settingsWindow=new BrowserWindow({title:'RemiPet 设置',width:868,height:592,minWidth:644,minHeight:452,
   show:false,fullscreenable:false,titleBarStyle:process.platform==='darwin'?'hiddenInset':'default',autoHideMenuBar:true,backgroundColor:'#00000000',
   webPreferences:{preload:path.join(__dirname,'renderer/prefs-preload.js'),devTools:false,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 localShortcut(panel);
 panel.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 panel.webContents.on('will-navigate',e=>e.preventDefault());
 panel.webContents.on('will-attach-webview',e=>e.preventDefault());
 const failed=()=>{
   if(settingsWindow!==panel || panel.isDestroyed() || quitting)return;
   panel.destroy();
   explain('设置未能显示，请从爪印菜单重新打开设置。');
 };
 const timeout=setTimeout(failed,15000);
 const prepared=onboarding.present(panel,welcoming,()=>{
   try{onboarding.markShown(data)}
   catch{explain('首次提示未能保存。请检查应用数据目录的写入权限，下次启动会重试。')}
 },failed);
 settingsReady=()=>{prepared()};
 panel.once('show',()=>{clearTimeout(timeout);settingsReady=null});
 panel.on('closed',()=>{
   clearTimeout(timeout);
   if(settingsWindow===panel){settingsWindow=null;settingsReady=null;welcoming=false}
 });
 panel.webContents.once('render-process-gone',failed);
 panel.loadFile(configPath).catch(failed);
}
function prefCommand(op,arg){
 if(verification&&['googleHook','claudeHook','import'].includes(op))return explain('验证包不修改客户端配置。');
 if(op==='read')return;
 if(op==='nametag'&&(arg?.key==='all'||keys.includes(arg?.key))&&typeof arg.on==='boolean')return setNameplate(arg.key,arg.on);
 if(op==='agyReplySummary'&&typeof arg==='boolean'){
   if(!arg)work.setAgyReplySummary(false);
   if(!saveConfig({agyReplySummary:arg}))throw Error('save');
   if(arg)work.setAgyReplySummary(true);
   return;
 }
 if(op==='prepared')return settingsReady?.();
 if(op==='client'&&keys.includes(arg?.key)&&typeof arg.on==='boolean')return changeClient(arg.key,arg.on);
 if(op==='clientVisible'&&keys.includes(arg?.key)&&typeof arg.on==='boolean')return toggleAgent(arg.key,arg.on);
 if(op==='claudeHook'&&typeof arg==='boolean')return configureClaude(arg);
 if(op==='googleHook'&&typeof arg==='boolean')return configureBridge(arg);
 if(op==='feel'&&arg&&Object.hasOwn(limits,arg.key)&&typeof arg.key==='string'&&Number.isInteger(arg.value)){
   const [lo,hi]=limits[arg.key];if(arg.value>=lo&&arg.value<=hi)return saveFeel({[arg.key]:arg.value});
 }
 if(op==='defaults')return saveFeel(defaults);

 if(op==='size'&&SIZE_PRESETS.some(v=>v[1]===arg))return action('尺寸').submenu.items[SIZE_PRESETS.findIndex(v=>v[1]===arg)].click();
 if(op==='show')return action('显示 / 隐藏').click();
 if(op==='position')return action('回到默认位置').click();

 if(op==='stop')return stopAll();
 if(work.mode==='demo'){

   if(op==='import')return importLayout();
   if(op==='play'&&AGENTS.includes(arg?.agent)&&Object.hasOwn(scenarios,arg.name)&&runtime[arg.agent].win)return simulate(arg.agent,arg.name);
   if(op==='tour')return runDemo();
   if(op==='end')return advanceDemo?.(true);
 }
 throw Error('invalid');
}
ipcMain.handle('prefs:command',async(e,op,arg)=>{
 const wc=settingsWindow?.webContents;
 if(!wc||e.sender!==wc||e.senderFrame!==wc.mainFrame||wc.getURL()!==require('node:url').pathToFileURL(configPath).href)throw Error('invalid sender');
 try{
   configFailed=false;
   const result=prefCommand(op,arg);
   if(op!=='tour')await result;
   return {ok:!configFailed,state:preferences()};
 }catch{return {ok:false,state:preferences()}}
});

let openPopup;
function showPetMenu(e){
 const key=agentOf(e.sender);
 if(!key||e.senderFrame!==e.sender.mainFrame||openPopup)return;
 const win=runtime[key]?.win;
 if(!win||win.isDestroyed()||!win.isVisible()||!runtime[key].ready)return;
 const session=work.menus().find(item=>item.label===names[key]+' · 监听会话');
 const items=[{label:'RemiPet · '+names[key],enabled:false},
   ...(session?[session]:[]),
   {label:'隐藏 '+names[key],click:()=>{
     if(runtime[key]?.win===win)toggleAgent(key,false);
   }},
   {label:'桌宠显示',submenu:keys.map(k=>({label:names[k],type:'checkbox',
     checked:!!runtime[k]?.win?.isVisible(),click:()=>toggleAgent(k,!runtime[k]?.win?.isVisible())}))},
   {type:'separator'},{label:'设置…',click:openSettings}];
 const popup=openPopup=Menu.buildFromTemplate(items);
 const done=()=>{if(openPopup===popup)openPopup=null};
 popup.once('menu-will-close',done);
 // No CSS-to-screen conversion. Electron uses the cursor on its own display.
 try{popup.popup({window:win,callback:done})}catch{done()}
}
function buildTray() {
  if(quitting)return;
  if (!tray) {
    const mac=process.platform==='darwin';
    const image=nativeImage.createFromPath(path.join(__dirname,'renderer',mac?'PawTemplate.png':'PawWin.png'));
    if(image.isEmpty())throw Error('Missing RemiPet tray icon');
    if(mac)image.setTemplateImage(true);
    tray = new Tray(image);
    tray.setToolTip('RemiPet');
  }
  const sizeItems = SIZE_PRESETS.map(([label, scale]) => ({
    label,
    type: 'radio',
    checked: Math.abs(winSize().scale - scale) < 0.01,
    click: () => {
      if(!saveConfig({ scale }))return;
      for (const agent of agentsNow()) {
        const win = runtime[agent].win;
        if (!win || win.isDestroyed()) continue;
        const [x, y] = win.getPosition();
        const [oldW,oldH] = win.getSize();
        const { w, h } = winSize();
        win.setBounds(frame(x+inset(oldW),y+oldH-inset(oldW)-h,w,h));
        pushRealState(agent); // 宽度变了内容会重排,让渲染层重新上报再长高
      }
      buildTray();
    },
  }));
  const testItems = AGENTS.map(agent=>({
    label:agent==='claude'?'Claude':'Codex',
    submenu:Object.keys(scenarios).map(label=>({label,click:()=>simulate(agent,label)}))
  }));

  const wanted=requests(),live=work.mode!=='demo',connected=keys.filter(k=>work.enabled(k));
  const status=work.pending?'正在接入 Claude Code':connected.length===1?'监听中 · 仅 '+names[connected[0]]:
   connected.length?'监听中 · 已接入 '+connected.length+' 项':'预览 · 未接入';
  const errors=keys.filter(k=>work.summary(k).error);
  const summary=status+(errors.length?' · '+errors.length+' 项异常':'');
  tray?.setToolTip('RemiPet · '+summary);
  const access=keys.map(k=>({label:names[k]+(errors.includes(k)?'（异常）':''),type:'checkbox',checked:wanted[k],enabled:k!=='claude'||!work.pending,
    click:()=>changeClient(k,!requests()[k])}));
  if(keys.some(k=>wanted[k]))access.push({type:'separator'},{label:'停止全部接入',click:stopAll});
  const display=keys.map(k=>({label:names[k],type:'checkbox',checked:!!runtime[k]?.win?.isVisible(),
    click:()=>toggleAgent(k,!runtime[k]?.win?.isVisible())}));
  const template=[{label:summary,enabled:false},{label:'接入管理',submenu:access},{label:'桌宠显示',submenu:display},...work.menus()];
  if(work.mode==='demo')template.push({label:'复制 Spine 尺寸和位置…',click:importLayout});
  template.push(
    { label: '显示 / 隐藏', click: () => {
      if(!agentsNow().some(k=>runtime[k].win)){toggleAgent('codex',true);return}
      const show=!agentsNow().some(k=>runtime[k].win?.isVisible());
      if(!saveConfig({allHidden:!show}))return;
      if(!show&&work.enabled('claude'))permissions.cleanup();
      for (const agent of agentsNow()) {
        const win = runtime[agent].win;
        if (win && !win.isDestroyed()) setPetVisible(win, show);
      }
      buildTray();
    } },
    { label: '尺寸', submenu: sizeItems },
    { label: '回到默认位置', click: () => {
      for (const agent of agentsNow()) {
        const win = runtime[agent].win;
        if (!win || win.isDestroyed()) continue;
        const p = defaultPosition(agent); // 基准高度下的位置;窗口长高时把顶边再抬高同量
        const [, curH] = win.getSize();
        win.setPosition(p.x-margin(winSize().w), p.y + margin(winSize().w) - (curH - winSize().h));
        savePetPos(agent, p.x, p.y);
      }
    } },
    { type: 'separator' },
    ...(!live? [ { label: '完整演示(过一遍所有状态)', click: () => runDemo() },
    { label:'结束演示',click:()=>advanceDemo?.(true) },
    { label: '模拟事件', submenu: testItems } ]:[]),
    { type: 'separator' },
    { label: '退出', click: () => app.quit() },
  );
  menu=Menu.buildFromTemplate(template);
  const take=label=>template.find(t=>t.label===label);
  const sep=()=>({type:'separator'});
  quickMenu=Menu.buildFromTemplate([{...template[0],label:'RemiPet · '+summary},take('接入管理'),take('桌宠显示'),take('显示 / 隐藏'),sep(),
    ...work.menus(),...(work.active.size?[sep()]:[]),{label:'设置…',accelerator:'CommandOrControl+,',registerAccelerator:false,click:openSettings},sep(),take('退出')]);
  tray?.setContextMenu(quickMenu);
  publishSettings();
}

// Exercise the existing semantic paths without starting a server, reading logs
// or installing hooks. All inputs are fixed local fixtures.
const scenarios={
  '待机':['idle','turn_aborted'], '思考':['thinking','task_started'],
  '阅读':['working','function_call','Read'], '书写':['working','function_call','apply_patch'],
  '等待':['waiting','approval_request'], '完成':['done','task_complete'],
  '出错':['error','error'], '睡觉':['sleeping','sleep'],
  '开心':['thinking','user_message','真棒'], '害羞':['thinking','user_message','谢谢'],
  '委屈':['thinking','user_message','笨蛋']
};
function simulate(agent,label) {
  if(work.mode!=='demo')return;
  const [state,type,arg]=scenarios[label];
  const core=runtime[agent].core;
  if (agent==='claude') {
    // The shared fixture maps only the event fields. No terminal discovery or transcripts.
    const event={idle:'SessionStart',thinking:'UserPromptSubmit',working:'PreToolUse',done:'Stop',
      error:'StopFailure',waiting:'Notification'}[state];
    const body=event?require('./shared/local-claude').buildBody(event,{
      session_id:'sample',tool_name:state==='working'?(arg==='Read'?'Read':'Write'):undefined,
      prompt:arg,message:state==='waiting'?'Waiting for your input':null,
    }):{session_id:'sample',state:'sleeping'};
    core.handleEvent({...body,terminal:{kind:'sample'}});
  }
  else if(type==='sleep') codexWatcher.send({sid:'sample'},{state});
  else codexWatcher.translate({sid:'sample'}, {type:type==='function_call'?'response_item':'event_msg',payload:{type,name:arg,message:arg}});
}
function project(pt,rect) {
  // Both APIs use virtual-desktop DIPs. Negative origins are valid.
  return {x:pt.x-rect.x,y:pt.y-rect.y};
}
function pointerTick(point) {
  for(const rt of Object.values(runtime)) {
    if(!rt.ready || !rt.win?.isVisible()) { rt.point=null; continue; }
    point ||= screen.getCursorScreenPoint();
    const rect=rt.win.getContentBounds();
    const p=project(point,rect);
    if(rt.point && rt.point.x===p.x && rt.point.y===p.y) continue;
    rt.point=p;
    rt.win.webContents.send('remi:point',p);
  }
}

// macOS 的遮挡和主动隐藏并不等价。托盘传递明确意图，遮挡由页面可见性处理。
function setPetVisible(win, visible) {
  if(!visible&&win===runtime.agy?.win)work?.feeds.get('agy')?.preview.clear();
  setImmediate(publishSettings);
  if (visible) win.showInactive();
  else win.hide();
  const wc = win.webContents;
  const notify = () => wc.send('remi:visible', visible);
  if (wc.isLoadingMainFrame()) wc.once('did-finish-load', notify);
  else notify();
}

function createPet(agent) {
  const rt = runtime[agent];
  if (rt.win && !rt.win.isDestroyed()) return;
  const { w, h } = winSize();
  const pos = savedPosition(agent) || defaultPosition(agent);
  const win = new BrowserWindow({
    ...frame(pos.x,pos.y,w,h),enableLargerThanScreen:true,
    show:false,
    transparent: true, frame: false, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, fullscreenable: false,
    webPreferences: { devTools:false, sandbox:true, contextIsolation:true, nodeIntegration:false, preload: path.join(__dirname, 'preload.js') },
  });
  localShortcut(win);
  win.setAlwaysOnTop(true,'floating');
  if(process.platform==='darwin')win.setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',e=>e.preventDefault());
  win.webContents.on('will-attach-webview',e=>e.preventDefault());
  win.on('moved',()=>{if(!win.isDestroyed())win.webContents.send('remi:display')});
  let previous=win.getBounds();
  win.on('resize',()=>{previous=win.getBounds()});
  win.on('move',()=>{
    const next=win.getBounds();
    if(rt.ready && win.isVisible() && !(rt.pointerMoveUntil>performance.now()) && previous.height===next.height && previous.width===next.width)
      win.webContents.send('remi:move',project(next,previous));
    previous=next;
  });
  win.once('ready-to-show',()=>{if(!win.isDestroyed()){if(!loadConfig().allHidden)win.showInactive();buildTray()}});
  win.loadFile(path.join(__dirname, 'renderer', 'pet.html'), { query: { agent, nametag:hasNameplate(agent)?'1':'0', elastic:'1' } });

  let saveTimer = null;
  win.on('moved', () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const [x, y] = win.getPosition();
      const [, curH] = win.getSize();
      // 存底边锚定的基准位置:窗口可能正因气泡长高,直接存 y 会带上临时偏移
      savePetPos(agent,x+margin(winSize().w),y+curH-margin(winSize().w)-winSize().h);
    }, 500);
  });
  win.on('closed', () => { rt.win = null; rt.ready = false; });
  rt.win = win;
  rt.ready = false;
}

function destroyPet(agent) {
  if(agent==='agy')work?.feeds.get(agent)?.preview.clear();
  const rt = runtime[agent];
  if (rt.win && !rt.win.isDestroyed()) rt.win.destroy();
  rt.win = null;
  rt.ready = false;
}

function toggleAgent(agent,on){
  if(!keys.includes(agent))return;
  const hidden=loadConfig().allHidden;
  const states=hidden&&on?Object.fromEntries(keys.map(k=>[k,false])):agentsCfg();
  if(!saveConfig({agents:{...loadConfig().agents,...states,[agent]:on},...(on?{allHidden:false}:{})}))return;
  if(hidden&&on)for(const k of agentsNow())if(k!==agent&&runtime[k]?.win&&!runtime[k].win.isVisible())destroyPet(k);
  if(on){
    ensureCore(agent);
    if(!work.enabled(agent)&&!runtime[agent].core.sessions.size)runtime[agent].core.handleEvent({session_id:'sample',state:'idle',event:'SessionStart'});
    if(runtime[agent].win)setPetVisible(runtime[agent].win,true);
    else createPet(agent);
  }else{
    if(agent==='claude')permissions.cleanup();
    if(runtime[agent])destroyPet(agent);
    if(!work.enabled(agent)&&!AGENTS.includes(agent)&&runtime[agent]){runtime[agent].core?.dispose();delete runtime[agent]}
  }
  buildTray();
}

// 权限卡片变化:claude 未勾选时逐张放行(decide 会再次触发本回调,自然排空)
function onPermChange() {
  if (!agentsCfg().claude) {
    const card = permissions.first();
    if (card) { permissions.decide(card.id, 'pass'); return; }
  }
  pushRealState('claude');
}

function agentOf(sender) {
  for (const agent of agentsNow()) {
    const rt = runtime[agent];
    if (rt.win && !rt.win.isDestroyed() && rt.win.webContents === sender) return agent;
  }
  return null;
}

if (!app.requestSingleInstanceLock()) app.quit();
else

app.whenReady().then(() => {
  if (process.platform === 'darwin') app.dock.hide();
  if(process.platform==='win32')Menu.setApplicationMenu(null);
  const {pathToFileURL}=require('node:url');

  const allowed=new Set();
  try {
    const integrity=require('./integrity.json');
    if(!integrity[verification?'renderer/fixture.js':'assets/live2d/Remi/model.model3.json']) throw Error('index');
    for(const [file,hash] of Object.entries(integrity)){
      const absolute=path.join(__dirname,file);
      if(require('node:crypto').createHash('sha256').update(fs.readFileSync(absolute)).digest('hex')!==hash)
        throw Error(file);
      allowed.add(pathToFileURL(absolute).href);
    }
  } catch {
    dialog.showErrorBox('RemiPet 无法启动','内置蕾米模型或渲染资源缺失或损坏。请重新获取完整应用。');
    app.quit();
    return;
  }
  session.defaultSession.webRequest.onBeforeRequest(({url},cb)=>{
    const u=new URL(url);
    u.search=''; u.hash='';
    cb({cancel: !allowed.has(u.href) && !['data:','blob:'].includes(u.protocol)});
  });

  runtime.claude.core = new Core('claude');
  runtime.claude.core.on('update', () => pushRealState('claude'));
  runtime.claude.core.on('session-end', (sid) => permissions.sweepSession(sid));

  runtime.codex.core = new Core('codex');
  runtime.codex.core.on('update', () => pushRealState('codex'));
  codexWatcher = new CodexWatcher(runtime.codex.core);

  permissions = createPermissions({ onChange: onPermChange });

  work=new Work({data,rt:runtime,permissions,bridge,agyReplySummary:loadConfig().agyReplySummary===true,notify:buildTray,reset:resetInputs,blocked:explain});
  buildTray();
  for(const agent of AGENTS)simulate(agent,'待机');
  pointerTimer=setInterval(()=>pointerTick(),50);

  ipcMain.on('remi:petMenu',showPetMenu);
  ipcMain.on('remi:passPointer',(e,on)=>{
    const a=agentOf(e.sender);
    if(a && typeof on==='boolean')runtime[a].win.setIgnoreMouseEvents(on,{forward:true});
  });
  ipcMain.on('remi:dragBy',(e,dx,dy)=>{
    const a=agentOf(e.sender);
    if(!a || !Number.isFinite(dx) || !Number.isFinite(dy))return;
    const win=runtime[a].win;
    if(!win.isVisible())return;
    const rt=runtime[a];
    rt.pointerMoveUntil=performance.now()+85;
    const [x,y]=win.getPosition();
    const rect=win.getBounds();
    rect.x=x+Math.round(dx);rect.y=y+Math.round(dy);
    if(screen.getAllDisplays().some(({bounds:b})=>rect.x+rect.width-inset(rect.width)>b.x && rect.x+inset(rect.width)<b.x+b.width &&
      rect.y+rect.height-inset(rect.width)>b.y && rect.y+inset(rect.width)<b.y+b.height))win.setPosition(rect.x,rect.y);
  });
  ipcMain.on('remi:ready', (e) => {
    const agent = agentOf(e.sender);
    if (!agent) return;
    runtime[agent].point=null;
    runtime[agent].ready = true;
    e.sender.send('pet:nametag',hasNameplate(agent));
    e.sender.send('pet:feel',feelValues());
    pushRealState(agent);
  });
  ipcMain.on('remi:decide', (e, { id, behavior }) => {
    if(id==='demo' && agentOf(e.sender)===demoAgent) return advanceDemo?.();
    if (agentOf(e.sender) !== 'claude') return; // 一键批准只属于 claude 宠
    permissions.decide(id, behavior === 'allow' ? 'allow' : 'deny');
  });
  ipcMain.on('remi:focus', (e, target) => {
    const agent = agentOf(e.sender);
    if (!agent || target!==runtime[agent].focusTarget) return;
    if(agent===demoAgent) return advanceDemo?.();
    if(work.enabled(agent))work.focus(agent,target);
    else if(AGENTS.includes(agent))simulate(agent,'待机');
  });
  ipcMain.on('remi:size', (e, s) => {
    const agent = agentOf(e.sender);
    if (agent && s && typeof s === 'object') {
      applyContentSize(agent, Number(s.bubble) || 0, Number(s.actions) || 0);
    }
  });

  const en=agentsCfg(),wanted=requests();
  for(const key of keys)if(en[key]){ensureCore(key);createPet(key)}
  for(const key of keys)if(wanted[key])changeClient(key,true,true);
  if(onboarding.needsWelcome(data)&&onboarding.interactive(app))openSettings();

});

// 两个监听都关掉时窗口归零,app 靠托盘活着;退出只走托盘「退出」
app.on('window-all-closed', () => {});
app.on('will-quit', () => {
  quitting=true;
  clearInterval(pointerTimer);
  work?.stop('',true);
  permissions?.cleanup();

  for(const t of codexWatcher?.waitTimers.values()||[])clearTimeout(t);
  for(const rt of Object.values(runtime))rt.core?.dispose();
});
