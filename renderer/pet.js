'use strict';

// RemiPet 渲染器(Live2D 版):pixi-live2d-display 渲染模型,按主进程推送的
// 语义动作键(idle/think/read/write/wait/done/error/sleep/happy/shy/sad)
// 查模型目录里的 pet.json,换成该模型的 motion / expression / 参数覆盖。
// 对外契约与 Spine 版完全一致:__setAnim / __setBubble / __setActions / __ready / icon-mode。

/* global PIXI, Live2DCubismCore */

const params = new URLSearchParams(location.search);
if (params.has('debug')) document.body.classList.add('debug');
// 生成图标 / 对照表时铺满画布,不留气泡空间
if (params.has('icon')) document.body.classList.add('icon-mode');
// 哪只宠:claude(默认,红)/ codex(绿),配色和脚边名牌跟着走
const agent = params.get('agent') === 'codex' ? 'codex' : 'claude';
document.body.classList.add(`agent-${agent}`);
document.getElementById('nametag').textContent = agent === 'codex' ? 'Codex' : 'Claude';

// —— 气泡 ——
const bubbleEl = document.getElementById('bubble');
const bubbleTextEl = document.getElementById('bubble-text');
let bubbleTimer = null;

function setBubble(text, tone) {
  clearTimeout(bubbleTimer);
  bubbleEl.classList.remove('tone-error', 'tone-warn');
  if (!text) { bubbleEl.classList.remove('show'); return; }
  if (tone === 'error') bubbleEl.classList.add('tone-error');
  if (tone === 'warn') bubbleEl.classList.add('tone-warn');
  bubbleTextEl.textContent = text;
  bubbleEl.classList.add('show');
  // 内容被限高裁掉时打个渐隐标记
  requestAnimationFrame(() => {
    const clipped = bubbleTextEl.scrollHeight > bubbleTextEl.clientHeight + 1;
    bubbleEl.classList.toggle('clipped', clipped);
  });
}
window.__setBubble = setBubble;

// —— 操作按钮行:权限卡片 → 批准/拒绝(+去回复);等待回话 → 去回复 ——
const actionsEl = document.getElementById('actions');
const btnAllow = document.getElementById('btn-allow');
const btnDeny = document.getElementById('btn-deny');
const btnFocus = document.getElementById('btn-focus');
let currentPermId = null;

function setActions(permission, canFocus) {
  currentPermId = permission ? permission.id : null;
  btnAllow.style.display = permission ? '' : 'none';
  btnDeny.style.display = permission ? '' : 'none';
  btnFocus.style.display = canFocus ? '' : 'none';
  actionsEl.classList.toggle('show', !!permission || !!canFocus);
}
window.__setActions = setActions;

btnAllow.addEventListener('click', () => { if (currentPermId && window.remiAPI) window.remiAPI.decide(currentPermId, 'allow'); });
btnDeny.addEventListener('click', () => { if (currentPermId && window.remiAPI) window.remiAPI.decide(currentPermId, 'deny'); });
btnFocus.addEventListener('click', () => { if (window.remiAPI) window.remiAPI.focus(); });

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

// 窗口随内容长高/缩回之后重新判定裁切标记
window.addEventListener('resize', () => {
  requestAnimationFrame(() => {
    if (!bubbleEl.classList.contains('show')) return;
    bubbleEl.classList.toggle('clipped', bubbleTextEl.scrollHeight > bubbleTextEl.clientHeight + 1);
  });
});

// —— Live2D ——
const DEFAULT_MODEL = new URL('../assets/live2d/mao/Mao.model3.json', location.href).href;
const playerEl = document.getElementById('player');
let pixiApp = null;
let model = null;
let manifest = { actions: {} };   // 模型目录里的 pet.json
let currentAction = null;
let actionToken = 0;              // 递增:动作切换后让旧的循环定时器失效
let paramOverrides = null;        // 当前动作要每帧强写的参数(如闭眼)
const paramIndex = {};
const motionMeta = {};            // group → [duration 秒]
window.__ready = false;

function modelUrl() {
  const m = params.get('model');
  if (!m) return DEFAULT_MODEL;
  return /^file:/.test(m) ? m : 'file://' + encodeURI(m);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 运行时/模型缺失时给出引导,而不是白屏
function showGuide(html) {
  playerEl.innerHTML =
    '<div style="padding:14px;font-size:12px;line-height:1.7;color:#7a4a52;'
    + 'background:rgba(255,255,255,.94);border-radius:10px;margin:8px;-webkit-app-region:no-drag">'
    + html + '</div>';
  window.__ready = true;
  if (window.remiAPI) window.remiAPI.rendererReady();
}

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
  const s = Math.min(W / ow, H / oh) * (Number(manifest.scale) || 1);
  model.scale.set(s);
  model.x = W / 2 + (Number(manifest.offsetX) || 0) * W;
  model.y = H / 2 + (Number(manifest.offsetY) || 0) * H;
}

// 每帧在 coreModel.update() 之前强写参数(动作/眨眼/物理都已算完,这里最后说了算)
function applyOverrides() {
  if (!paramOverrides || !model) return;
  const core = model.internalModel.coreModel;
  const raw = typeof core.getModel === 'function' ? core.getModel() : null;
  for (const [id, v] of Object.entries(paramOverrides)) {
    let idx = paramIndex[id];
    if (idx == null) {
      idx = raw && raw.parameters ? raw.parameters.ids.indexOf(id) : -1;
      paramIndex[id] = idx;
    }
    if (idx >= 0) core.setParameterValueByIndex(idx, Number(v));
  }
}

function actionDef(name) {
  const a = manifest.actions || {};
  return a[name] || a.idle || {};
}

function resetExpression() {
  const em = model.internalModel.motionManager.expressionManager;
  if (em && typeof em.resetExpression === 'function') em.resetExpression();
}

function motionDuration(group, index) {
  return (motionMeta[group] && motionMeta[group][index]) || 0;
}

// 播一个动作的 motion;loop 时按时长到点重播,直到动作被切换
async function playMotion(def, token) {
  const [group, index] = def.motion;
  try {
    await model.motion(group, index, PIXI.live2d.MotionPriority.FORCE);
  } catch (e) { console.error('motion failed', group, index, e); return; }
  if (def.loop && token === actionToken) {
    const ms = Math.max(300, motionDuration(group, index) * 1000 - 80);
    setTimeout(() => { if (token === actionToken) playMotion(def, token); }, ms);
  }
}

function setAction(name) {
  if (!model) return;
  const def = actionDef(name);
  currentAction = name;
  actionToken++;
  paramOverrides = def.params && typeof def.params === 'object' ? def.params : null;
  if (def.expression != null) model.expression(def.expression);
  else resetExpression();
  if (Array.isArray(def.motion) && def.motion.length === 2) playMotion(def, actionToken);
  else model.internalModel.motionManager.stopAllMotions(); // 让 Idle 组自动接管
}

function setAnim(name) {
  if (!model || !name || name === currentAction) return;
  setAction(name);
}

// —— 调试 / 工具脚本钩子 ——
window.__setAnim = (name) => { currentAction = null; setAnim(name); };
window.__setExpression = (name) => { if (!model) return; if (name == null) resetExpression(); else model.expression(name); };
window.__playMotion = (group, index) => model && model.motion(group, index, PIXI.live2d.MotionPriority.FORCE);
window.__actionDuration = (name) => {
  const def = actionDef(name);
  return Array.isArray(def.motion) ? motionDuration(def.motion[0], def.motion[1]) : 0;
};
window.__pause = (on) => {
  if (!pixiApp) return;
  if (model) model.autoUpdate = !on;
  if (on) pixiApp.ticker.stop(); else pixiApp.ticker.start();
};
window.__modelInfo = () => {
  if (!model) return null;
  const s = model.internalModel.settings;
  const core = model.internalModel.coreModel;
  const raw = typeof core.getModel === 'function' ? core.getModel() : null;
  const motions = {};
  for (const [g, defs] of Object.entries(s.motions || {})) motions[g] = defs.length;
  return {
    expressions: (s.expressions || []).map((e) => e.Name),
    motions,
    durations: motionMeta,
    params: raw && raw.parameters ? Array.from(raw.parameters.ids) : [],
    size: [model.internalModel.originalWidth, model.internalModel.originalHeight],
  };
};

async function boot() {
  if (typeof Live2DCubismCore === 'undefined' || !window.PIXI || !PIXI.live2d) {
    return showGuide('<b>还没有 Live2D 运行时</b><br>在项目目录执行 <code>npm run setup</code>'
      + '<br>(自动从官方来源下载 Cubism Core 与示例模型)');
  }
  const url = modelUrl();
  try { manifest = await loadJson(new URL('pet.json', url).href); } catch { manifest = { actions: {} }; }

  const canvas = document.createElement('canvas');
  playerEl.appendChild(canvas);
  pixiApp = new PIXI.Application({
    view: canvas, backgroundAlpha: 0, resizeTo: playerEl,
    antialias: true, autoDensity: true, resolution: window.devicePixelRatio || 1,
  });

  try {
    model = await PIXI.live2d.Live2DModel.from(url, { autoInteract: false });
  } catch (e) {
    console.error('live2d load error:', e);
    return showGuide(`<b>模型加载失败</b><br>${escapeHtml((e && e.message) || e)}<br>试试 <code>npm run setup</code>`);
  }

  // 预读各 motion 的时长(循环重播与录 GIF 都要用)
  const settings = model.internalModel.settings;
  const base = new URL('.', url);
  for (const [group, defs] of Object.entries(settings.motions || {})) {
    motionMeta[group] = await Promise.all(defs.map(async (d) => {
      try { const j = await loadJson(new URL(d.File, base).href); return Number(j.Meta && j.Meta.Duration) || 0; } catch { return 0; }
    }));
  }

  model.anchor.set(0.5, 0.5);
  pixiApp.stage.addChild(model);
  fit();
  pixiApp.renderer.on('resize', fit);
  // #player 高度会随气泡增减而变(窗口不一定变),自己盯着它
  new ResizeObserver(() => { pixiApp.resize(); fit(); }).observe(playerEl);
  model.internalModel.on('beforeModelUpdate', applyOverrides);

  window.__model = model;
  setAction('idle');
  window.__ready = true;
  if (window.remiAPI) window.remiAPI.rendererReady();
}

boot();

// 主进程推送:{ state, animation, bubble, tone, permission, canFocus }
if (window.remiAPI) {
  window.remiAPI.onUpdate((u) => {
    if (u.animation) setAnim(u.animation);
    setBubble(u.bubble || null, u.tone);
    setActions(u.permission || null, !!u.canFocus);
    reportSize();
  });
}
