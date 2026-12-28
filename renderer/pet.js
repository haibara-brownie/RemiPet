'use strict';

// 此页面只加载打包时验证的蕾米，双窗仅通过 agent 选择名牌。
const params=new URLSearchParams(location.search);
const labels={codex:'Codex',claude:'Claude',agy:'agy CLI',antigravity:'Antigravity',dsh:'DSH'};
const agent=Object.hasOwn(labels,params.get('agent'))?params.get('agent'):'claude';
document.body.classList.add(`agent-${agent}`);
const nametag=document.getElementById('nametag');
nametag.textContent=labels[agent];
nametag.hidden=params.get('nametag')==='0';
window.remiAPI?.onNametag?.(show=>{
  nametag.hidden=!show;
  if(!sample && jelly && windowVisible) scheduleDraw();
});

// —— 气泡 ——
const bubbleEl = document.getElementById('bubble');
const bubbleTextEl = document.getElementById('bubble-text');

function setBubble(text, tone, mark='') {
  if(mark){bubbleEl.dataset.mark=mark;bubbleTextEl.dataset.mark=mark}
  else {delete bubbleEl.dataset.mark;delete bubbleTextEl.dataset.mark}
  bubbleEl.classList.remove('tone-error', 'tone-warn', 'clipped');
  bubbleTextEl.textContent = text || '';
  if (!text) { bubbleEl.classList.remove('show'); return; }
  if (tone === 'error') bubbleEl.classList.add('tone-error');
  if (tone === 'warn') bubbleEl.classList.add('tone-warn');
  bubbleEl.classList.add('show');
  scheduleLayout();
}


// —— 操作按钮行:权限卡片 → 批准/拒绝(+去回复);等待回话 → 去回复 ——
const actionsEl = document.getElementById('actions');
const btnAllow = document.getElementById('btn-allow');
const btnDeny = document.getElementById('btn-deny');
const btnFocus = document.getElementById('btn-focus');
let currentPermId = null;
let focusTarget='';

function setActions(permission, canFocus) {
  currentPermId = permission ? permission.id : null;
  btnAllow.style.display = permission ? '' : 'none';
  btnDeny.style.display = permission ? '' : 'none';
  btnFocus.style.display = canFocus ? '' : 'none';
  actionsEl.classList.toggle('show', !!permission || !!canFocus);
  actionsEl.classList.toggle('triple', !!permission && !!canFocus);
}


btnAllow.addEventListener('click', () => { if (currentPermId && window.remiAPI) window.remiAPI.decide(currentPermId, 'allow'); });
btnDeny.addEventListener('click', () => { if (currentPermId && window.remiAPI) window.remiAPI.decide(currentPermId, 'deny'); });
btnFocus.addEventListener('click', () => { if (window.remiAPI) window.remiAPI.focus(focusTarget); });

// 把气泡/按钮的实际内容高度报给主进程,由它把窗口向上加高来容纳,
// 人物区永远保持完整大小。内容高度只取决于固定的窗口宽度 → 不会来回震荡。
function reportSize() {
  if (!window.remiAPI || !window.remiAPI.reportSize) return;
  requestAnimationFrame(() => {
    const bubble = bubbleEl.classList.contains('show') ? bubbleTextEl.scrollHeight + 22 : 0;
    const actions = actionsEl.classList.contains('show') ? actionsEl.offsetHeight + 6 : 0;
    window.remiAPI.reportSize({ bubble: Math.ceil(bubble), actions: Math.ceil(actions) });
  });
}

// 同一帧的窗口、气泡、人物区变化合并处理，不在 ResizeObserver 内写尺寸。
const sample=window.parent!==window && params.get('sample')==='1';
let pad=0;
function measurePad(){
  if(params.get('elastic')!=='1')return;
  pad=sample?51:(innerWidth-Math.round(innerWidth/1.6))/2;
  document.body.classList.add('elastic');
  document.body.classList.toggle('small',innerWidth-2*pad<180);
  document.body.style.setProperty('--pad',pad+'px');
}
measurePad();
let layoutFrame = 0;
function scheduleLayout() {
  if (layoutFrame) return;
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0;
    const clipped = bubbleEl.classList.contains('show')
      && bubbleTextEl.scrollHeight > bubbleTextEl.clientHeight + 1;
    bubbleEl.classList.toggle('clipped', clipped);
    if (!pixiApp) return;
    measurePad();
    const w=playerEl.clientWidth+2*pad,h=playerEl.clientHeight+2*pad;
    const resolution=window.devicePixelRatio||1;
    if (w && h && (w !== pixiApp.screen.width || h !== pixiApp.screen.height || resolution!==pixiApp.renderer.resolution)) {
      pixiApp.renderer.resolution=resolution;
      pixiApp.renderer.resize(w, h);
      fit();
    }
  });
}
const layout = new ResizeObserver(scheduleLayout);
layout.observe(bubbleTextEl);

// —— Live2D ——
const REMI = new URL('../assets/live2d/Remi/model.model3.json', location.href);
const playerEl = document.getElementById('player');
let pixiApp = null;
let model = null;
let sitting = null;
let serial;
const pat = document.createElement('button');
pat.id='pat'; pat.title='摸摸头'; pat.setAttribute('aria-label','摸摸头');
// Opaque parts of the Ink model accept taps. The name plate remains a native
// drag region. Hit-testing uses the last composited WebGL alpha without DOM UI.
let jelly=null,gesture=null,passThrough=false,hover=null;
const nowSec=()=>performance.now()/1000;
function sampleTime(e){
  const t=nowSec(),eventTime=e.timeStamp/1000;
  return e.isTrusted && eventTime<=t && t-eventTime<.1 ? eventTime : t;
}
function pass(on){
  if(on===passThrough)return;
  passThrough=on;window.remiAPI?.passPointer?.(on);
}
function alphaAt(x,y){
  const rect=pixiApp?.view.getBoundingClientRect();
  if(!pixiApp||x<rect.left||x>=rect.right||y<rect.top||y>=rect.bottom)return false;
  const gl=pixiApp.renderer.gl,px=new Uint8Array(4);
  const u=Math.floor((x-rect.left)*gl.drawingBufferWidth/rect.width);
  const v=Math.floor((y-rect.top)*gl.drawingBufferHeight/rect.height);
  gl.readPixels(u,gl.drawingBufferHeight-1-v,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
  return px[3]>24;
}
function hit(x,y){
  let visible=false;
  pixiApp.renderer.once('postrender',()=>{visible=alphaAt(x,y)});
  pixiApp.render();
  return visible;
}
function refreshHover(){
  if(sample){sampleContour();return}
  if(!hover||!jelly||gesture||!windowVisible||document.hidden)return;
  const {x,y}=hover;
  const target=document.elementFromPoint(x,y);
  pass(target===pat&&!alphaAt(x,y));
}
function startJelly(im,builtin){
  if(!builtin||!sitting||!Jelly.supports(im))return;
  jelly=new Jelly();jelly.install(im);
  playerEl.append(pat);
  pixiApp.renderer.on('postrender',refreshHover);
}
// This page has no Electron bridge. Only its parent can set local feel values.
let sampleFrame=0, samplePointer=0, sampleX=0, sampleY=0;
// Keep the iframe still: only the transparent canvas moves, inside a fixed capture surface.
let sampleBounds=null,returnFrame=0,edgeX=0,edgeY=0,probeCanvas=null;
const sampleScale=()=>Math.min(1,innerWidth/271,innerHeight/323);
function placeSample(){
 if(!pixiApp)return;
 const b=sampleBounds,s=sampleScale();
 if(b){
   const left=3-innerWidth/2-b.l*s,right=innerWidth/2-3-b.r*s;
   const top=3-innerHeight/2-b.t*s,bottom=innerHeight/2-3-b.b*s;
   sampleX=edgeX<0?left:edgeX>0?right:Math.max(left,Math.min(right,sampleX));
   sampleY=edgeY<0?top:edgeY>0?bottom:Math.max(top,Math.min(bottom,sampleY));
 }
 pixiApp.view.style.transform='translate('+sampleX+'px,'+sampleY+'px) scale('+s+')';
}
function sampleContour(){
 if(!pixiApp)return;
 if(sampleBounds && !gesture && !returnFrame && !sampleX && !sampleY)return;
 // Reduce the composited alpha channel to logical points, including the wings and rebound.
 const w=pixiApp.screen.width,h=pixiApp.screen.height;
 if(!w||!h)return;
 if(!probeCanvas){
  const surface=document.createElement('canvas');
  surface.width=w;surface.height=h;
  probeCanvas=surface.getContext('2d',{willReadFrequently:true});
  probeCanvas.globalCompositeOperation='copy';
 }
 probeCanvas.drawImage(pixiApp.view,0,0,w,h);
 const pixels=probeCanvas.getImageData(0,0,w,h).data;
 let l=w,r=0,t=h,b=0;
 for(let i=3;i<pixels.length;i+=4){
  if(pixels[i]<5)continue;
  const n=i>>2,x=n%w,y=(n/w)|0;
  if(x<l)l=x;if(x>=r)r=x+1;if(y<t)t=y;if(y>=b)b=y+1;
 }
 if(l<r&&t<b)sampleBounds={l:l-w/2,r:r-w/2,t:t-h/2,b:b-h/2};
 placeSample();
}
function interruptReturn(){
 cancelAnimationFrame(returnFrame);returnFrame=0;edgeX=edgeY=0;
}
function localDrag(dx,dy,done=false){
 if(done){
  interruptReturn();
  if(closed||document.hidden){sampleX=sampleY=0;placeSample();return}
  const fromX=sampleX,fromY=sampleY,at=performance.now();
  if(!fromX&&!fromY)return;
  const tick=t=>{
   const u=Math.min(1,Math.max(0,(t-at)/275)),v=(1-u)**3;
   sampleX=fromX*v;sampleY=fromY*v;placeSample();
   returnFrame=u<1?requestAnimationFrame(tick):0;
  };
  returnFrame=requestAnimationFrame(tick);
  return;
 }
 if(dx)edgeX=0;if(dy)edgeY=0;
 const x=sampleX+dx,y=sampleY+dy;
 sampleX=x;sampleY=y;placeSample();
 if(dx&&sampleX!==x)edgeX=Math.sign(dx);
 if(dy&&sampleY!==y)edgeY=Math.sign(dy);
}
function sampleReady(){
 if(!sample)return;
 parent.postMessage({remiSample:jelly?'ready':'failed'},'*');
}
function playSample(op){
 if(!jelly||closed||document.hidden||gesture&&gesture.id!==samplePointer)return;
 cancelAnimationFrame(sampleFrame);
 if(gesture?.id===samplePointer)release({pointerId:samplePointer});
 const start=performance.now(),id=samplePointer+1000;
 samplePointer=id;
 const emit=(type,x)=>pat.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,button:0,
  buttons:type==='pointerup'?0:1,clientX:innerWidth*.5,clientY:innerHeight*.37,
  screenX:400+x,screenY:240,pointerId:id,isPrimary:true,pointerType:'mouse'}));
 emit('pointerdown',0);
 const tick=now=>{
  if(closed||gesture?.id!==id)return;
  const t=Math.max(0,now-start);
  if(op==='tap'){
   if(t>=65){emit('pointerup',0);return}
  }else{
   const x=t<100?-Math.min(45,t*.45):Math.min(53,-45+(t-100)*1.04);
   emit('pointermove',x);
   if(t>=195){emit('pointerup',x);return}
  }
  sampleFrame=requestAnimationFrame(tick);
 };
 sampleFrame=requestAnimationFrame(tick);
}
if(sample){
 document.body.classList.add('sample');
 window.addEventListener('message',event=>{
  if(event.source!==parent||!event.data?.remiControl)return;
  const {remiControl:op,values}=event.data;
  if(op==='feel'){
   for(const [k,[lo,hi]]of Object.entries(FEEL_LIMITS)){
    const n=values?.[k];
    if(Number.isInteger(n)&&n>=lo&&n<=hi)feel[k]=n;
   }
  }else if(op==='tap'||op==='sling')playSample(op);
  else if(op==='cancel')cancelPress();
 });
 window.addEventListener('resize',placeSample);
 window.addEventListener('pagehide',()=>{
  cancelAnimationFrame(sampleFrame);interruptReturn();probeCanvas=null;
 },{once:true});
}

function cancelPress(){
  const g=gesture;
  if(sample&&g)localDrag(0,0,true);
  gesture=null;
  if(g && pat.hasPointerCapture(g.id))pat.releasePointerCapture(g.id);
  if(sitting)sitting.touch=-9;
  const moving=jelly?.active||jelly?.trail.active;
  jelly?.trail.clear();
  jelly?.reset();hover=null;pass(false);
  if(moving && !closed)scheduleDraw();
}
function stopJelly(){
  cancelPress();
  if(jelly){
    pixiApp.renderer.off('postrender',refreshHover);
    jelly.detach();jelly=null;
  }
  pat.remove();
}
function grip(x,y){
  const r=pixiApp.view.getBoundingClientRect();
  const unit=model.scale.x*model.internalModel.originalWidth/8.62*(sample?sampleScale():1);
  jelly.trail.limitX=(r.width/2-2)/unit;
  jelly.trail.limitY=(r.height/2-2)/unit;
  if(!sample)return [(x-r.left-model.x)/unit,(model.y-y+r.top)/unit];
  return [(x-r.left-r.width/2)/unit,(r.height/2-y+r.top)/unit];
}
function push(x,y,t){
  jelly.press(t,...grip(x,y));
  scheduleDraw();
}
// Only the transparent canvas overlay owns the secondary gesture. The
// main process resolves the requesting pet and uses the native cursor.
const auxiliary=e=>e.button===2 || (e.ctrlKey && e.button===0 && navigator.platform.startsWith('Mac'));
let menuDown=false;
function openPetMenu(e){
  if(sample||gesture||!windowVisible||document.hidden||e.target!==pat||!jelly)return;
  if(hit(e.clientX,e.clientY))window.remiAPI?.petMenu();
  else pass(true);
}
document.addEventListener('pointerdown',e=>{
  menuDown=auxiliary(e);
  if(!menuDown)return;
  e.preventDefault();e.stopImmediatePropagation();
  openPetMenu(e);
},true);
document.addEventListener('contextmenu',e=>{
  e.preventDefault();e.stopImmediatePropagation();
  if(!menuDown)openPetMenu(e);
  menuDown=false;
},true);
document.addEventListener('click',e=>{
  if(auxiliary(e)){e.preventDefault();e.stopImmediatePropagation()}
},true);
pat.addEventListener('pointerdown',e=>{
  if(sample && e.isTrusted && gesture?.id===samplePointer && e.button===0){
    cancelAnimationFrame(sampleFrame);release({pointerId:samplePointer});
  }
  if(!jelly||gesture||e.button!==0||e.isPrimary===false||!windowVisible||document.hidden)return;
  if(sample)interruptReturn();
  const body=hit(e.clientX,e.clientY);
  if(!sample&&!body)return;
  const rect=body?null:pixiApp.view.getBoundingClientRect();
  const gx=body?e.clientX:rect.left+rect.width*.5;
  const gy=body?e.clientY:rect.top+rect.height*.42;
  gesture={at:sampleTime(e),grip:grip(gx,gy),id:e.pointerId,x:e.screenX,y:e.screenY,threshold:Math.max(5,playerEl.clientWidth*.03),drag:false};
  try{pat.setPointerCapture(e.pointerId)}catch{}
  pass(false);
  if(currentAction!=='sleep')push(gx,gy,gesture.at);
  e.preventDefault();
});
function release(e){
  if(!gesture||e.pointerId!==gesture.id)return;
  if(e.button===2)return;
  const g=gesture;gesture=null;
  if(pat.hasPointerCapture(g.id))pat.releasePointerCapture(g.id);
  if(sample)localDrag(0,0,true);
  if(g.drag){jelly?.trail.release(nowSec());scheduleDraw();return}
  if(currentAction==='sleep'||!jelly)return;
  jelly.release(sampleTime(e));sitting.touch=sitting.time;
  scheduleDraw();
}
window.addEventListener('pointermove',e=>{
  if(!jelly)return;
  if(!gesture){
    hover={x:e.clientX,y:e.clientY};
    return;
  }
  if(gesture.id!==e.pointerId)return;
  if(!(e.buttons&1)){cancelPress();return}
  const dx=Math.round(e.screenX-gesture.x),dy=Math.round(e.screenY-gesture.y);
  if(!dx&&!dy)return;
  if(!gesture.drag && Math.hypot(dx,dy)<gesture.threshold)return;
  if(!gesture.drag){
    gesture.drag=true;jelly.reset();sitting.touch=-9;sitting.moved=-9;
    jelly.trail.start(gesture.at,...gesture.grip);
    scheduleDraw();
  }
  // Use motion in virtual-desktop DIPs, independent of the moving client area.
  if(sample)localDrag(dx,dy);else window.remiAPI.dragBy(dx,dy);
  gesture.x+=dx;gesture.y+=dy;
  const moving=jelly.trail.active;
  if(currentAction!=='sleep')jelly.trail.move(sampleTime(e),dx,dy);
  if(!moving && jelly.trail.active)scheduleDraw();
},true);
window.addEventListener('pointerup',release,true);
for(const name of ['lostpointercapture','pointercancel'])pat.addEventListener(name,e=>{
  if(gesture?.id===e.pointerId)cancelPress();
});
window.addEventListener('blur',cancelPress);
pat.addEventListener('click',e=>{
  // Accessibility/keyboard activation only; pointer up already handled real taps.
  if(!jelly||e.detail||e.pointerType||gesture||currentAction==='sleep')return;
  jelly.press(nowSec(),0,2);jelly.release(sampleTime(e));sitting.touch=sitting.time;
  scheduleDraw();
});
window.remiAPI?.onPointer?.(({x,y}) => {
  if(!windowVisible||document.hidden)return;
  if(!jelly&&pad)pass(x<pad||x>=innerWidth-pad||y<pad||y>=innerHeight-pad);
  if(!sitting)return;
  const r=playerEl.getBoundingClientRect();
  if(jelly){
    hover={x,y};
    if(!gesture){
      const canvas=pixiApp.view.getBoundingClientRect();
      if(x<canvas.left||x>=canvas.right||y<canvas.top||y>=canvas.bottom)pass(false);
      else if(passThrough||x<r.left||x>=r.right||y<r.top||y>=r.bottom)pixiApp.render();
    }
  }
  sitting.point((x-r.left-r.width*.57)/Math.max(140,r.width*1.3),
                (y-r.top-r.height*.47)/Math.max(130,r.height*.9));
});
window.remiAPI?.onDisplay?.(scheduleLayout);
window.addEventListener('resize',scheduleLayout);
window.remiAPI?.onMotion?.(({x,y}) => {
  if(!sitting||!windowVisible||document.hidden||gesture?.drag)return;
  if(jelly && currentAction!=='sleep'){
    const t=nowSec(),trail=jelly.trail;
    if(t-trail.last>.13){grip(0,0);trail.start(t-1/60,0,-3.65)}
    const moving=trail.active;
    trail.move(t,x,y);
    if(trail.active&&!moving)scheduleDraw();
  }
  sitting.move(x,y);
});
let manifest = { actions: {} };   // 模型目录里的 pet.json
let currentAction = null;
let loading=true;
let closed=false;

async function loadJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.json();
}

// 按模型原始尺寸等比缩放居中;pet.json 可用 scale / offsetX / offsetY 微调
function fit() {
  if (!model || !pixiApp) return;
  const W = pixiApp.screen.width;
  const H = pixiApp.screen.height;
  const ow = model.internalModel.originalWidth || model.internalModel.width;
  const oh = model.internalModel.originalHeight || model.internalModel.height;
  if (!ow || !oh || !W || !H) return;
  const s = Math.min((W-2*pad) / ow, (H-2*pad) / oh) * (Number(manifest.scale) || 1);
  model.scale.set(s);
  model.x = W / 2 + (Number(manifest.offsetX) || 0) * W;
  model.y = H / 2 + (Number(manifest.offsetY) || 0) * H;
}

function setAction(name,id,since) {
  if(name!==currentAction){
    if(gesture&&!gesture.drag || name==="sleep"&&!gesture?.drag)cancelPress();
    else if(jelly && gesture?.drag && (name==="sleep"||currentAction==="sleep")){
      jelly.trail.clear();
      jelly.trail.start(nowSec(),...gesture.grip);
    }
  }
  currentAction=name;
  serial=id;
  sitting.select(Object.hasOwn(manifest.actions,name)?name:'idle',id,since);
  scheduleDraw();
}

function setAnim(name,id,since) {
  if (!model || !name || (name === currentAction && serial === id)) return;
  setAction(name,id,since);
}

// 不启动 Pixi 的逐刷新 rAF。一个定时器驱动原 ticker，模型按实际毫秒数推进。
let drawTimer = null;

let windowVisible = true;
function stopDraw() {
  clearTimeout(drawTimer);
  drawTimer = null;
}

function scheduleDraw() {
  stopDraw();
  if (!pixiApp || !model || loading ||  !windowVisible || document.hidden) return;
  const slow = currentAction === 'idle' || currentAction === 'sleep';

  function draw() {
    const now = performance.now();
    pixiApp.ticker.update(now);
    const period=(jelly?.active||jelly?.trail.active) ? 1000/60 : 1000/(slow || sitting?.effective==='idle' ? 12 : 30);
    drawTimer = setTimeout(draw, Math.max(0, period - (performance.now() - now)));
  }
  drawTimer = setTimeout(draw, 0);
}

function resumeDraw() {
  if(sitting) sitting.last=null;
  if (pixiApp) pixiApp.ticker.lastTime = performance.now();
  scheduleDraw();
  if (windowVisible && !document.hidden) scheduleLayout();
}
document.addEventListener('visibilitychange',()=>{cancelPress(); resumeDraw()});

function releaseModel(){
  stopDraw();
  stopJelly();stopDraw();sitting=null;
  if(model?.internalModel)model.destroy({texture:true,baseTexture:true});
  model=null;
}

function disposePlayer() {
  releaseModel();
  layout.unobserve(playerEl);
  if (pixiApp) {
    pixiApp.destroy(true, { children: true, texture: true, baseTexture: true });
    pixiApp = null;
  }
}

function createPlayer() {
  pixiApp = new PIXI.Application({
    width: playerEl.clientWidth+2*pad, height: playerEl.clientHeight+2*pad,
    backgroundAlpha: 0, autoStart: false,
    antialias: true, autoDensity: true, resolution: window.devicePixelRatio || 1,
  });
  // 未启用模型指针交互。拖动走原生区域，按钮走 DOM，无需 Pixi 持续轮询鼠标。
  pixiApp.renderer.plugins.interaction.useSystemTicker = false;
  playerEl.replaceChildren(pixiApp.view);
  layout.observe(playerEl);
  pixiApp.ticker.add(() => model.update(pixiApp.ticker.deltaMS));
}

async function startRemi() {
  try {
    if(!window.Live2DCubismCore || !window.PIXI?.live2d) throw Error('runtime');
    manifest=await loadJson(new URL('pet.json',REMI));
    sitting=new Sitting(manifest.actions);
    const options={autoInteract:false,autoUpdate:false,idleMotionGroup:'__manual',motionPreload:'NONE'};
    model=new PIXI.live2d.Live2DModel(options);
    await PIXI.live2d.Live2DFactory.setupLive2DModel(model,REMI.href,options);
    const im=model.internalModel;
    im.eyeBlink=im.breath=undefined;
    im.updateFocus=()=>{};
    im.motionManager.update=()=>false;
    await Promise.all(Object.values(manifest.actions).map(async ({motion:[group,i]})=>{
      const def=im.settings.motions[group][i];
      sitting.register(group,await loadJson(new URL(def.File,REMI)));
    }));
    if(closed)return;
    createPlayer();
    startJelly(im,true);
    model.anchor.set(.5,.5);
    pixiApp.stage.addChild(model);
    fit();
    im.on('beforeModelUpdate',()=>sitting.render(im.coreModel));
    pixiApp.ticker.lastTime=performance.now();
    loading=false;
    setAction('idle');
    if(sample)sampleReady();else window.remiAPI.rendererReady();
  } catch {
    if(closed)return;
    disposePlayer();
    if(sample)sampleReady();
    playerEl.textContent='内置蕾米模型加载失败。请检查图形环境或重新获取完整应用。';
    playerEl.style.cssText='background:white;color:#842735;padding:12px;font-size:13px';
  }
}

window.addEventListener('pagehide', () => {
  closed = true;
  layout.disconnect();
  cancelAnimationFrame(layoutFrame);
  disposePlayer();
}, { once: true });

startRemi();

// 主进程推送:{ state, animation, bubble, tone, permission, canFocus }
if (window.remiAPI) {
  window.remiAPI.onVisible((visible) => {
    if (windowVisible === visible) return;
    if(!visible)cancelPress();
    windowVisible = visible;
    resumeDraw();
  });

  window.remiAPI.onUpdate((u) => {
    focusTarget=u.focusTarget||'';
    if (!loading && u.animation) setAnim(u.animation,u.serial,u.since);
    const mark=u.permission?'审批':u.state==='error'||u.tone==='error'?'出错':
      u.state==='waiting'?'等待':u.state==='done'?'完成':u.tone==='warn'?'提醒':'';
    setBubble(u.bubble || null, u.tone, mark);
    setActions(u.permission || null, !!u.canFocus);
    reportSize();
  });
}
