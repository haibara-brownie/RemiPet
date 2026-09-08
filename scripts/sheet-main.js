'use strict';

// 对照表:把模型的每个表情截 1 帧、每个动作均匀截 6 帧,各拼成一张带名字的 PNG,
// 看图之后再写 pet.json 的动作映射 —— 不凭猜。
// 用法: npx electron scripts/sheet-main.js [某个 .model3.json 的绝对路径]
// 产物: /tmp/remi_sheet/exp-<表情>.png、motion-<组>-<序号>.png,以及 model-info.json

const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const OUT = '/tmp/remi_sheet';
const W = 220;
const H = 300;
const FRAMES = 6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(win, file) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(file, img.toPNG());
}

app.whenReady().then(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({
    width: W, height: H, show: true, frame: false, transparent: false,
    backgroundColor: '#f7f3ee', hasShadow: false,
  });
  const query = { icon: '1' };
  const modelArg = process.argv.slice(2).find((a) => a.endsWith('.model3.json'));
  if (modelArg) query.model = path.resolve(modelArg);
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'pet.html'), { query });
  for (let i = 0; i < 150; i++) {
    if (await win.webContents.executeJavaScript('window.__ready')) break;
    await sleep(100);
  }
  const info = await win.webContents.executeJavaScript('window.__modelInfo()');
  if (!info) { console.error('模型没加载起来,先跑 npm run setup'); app.exit(1); return; }
  fs.writeFileSync(path.join(OUT, 'model-info.json'), JSON.stringify(info, null, 2));
  console.log(`模型尺寸 ${info.size.join('x')}  表情 ${info.expressions.length} 个  动作组 ${JSON.stringify(info.motions)}`);
  console.log(`参数 ${info.params.length} 个:${info.params.join(' ')}`);

  // 表情:停掉动作只看脸
  await win.webContents.executeJavaScript('window.__model.internalModel.motionManager.stopAllMotions()');
  for (const name of info.expressions) {
    await win.webContents.executeJavaScript(`window.__setExpression(${JSON.stringify(name)})`);
    await sleep(700);
    await shot(win, path.join(OUT, `exp-${name}.png`));
    console.log(`  exp ${name}`);
  }
  await win.webContents.executeJavaScript('window.__setExpression(null)');
  await sleep(500);

  // 动作:按时长均匀取 6 帧,横向拼接
  for (const [group, count] of Object.entries(info.motions)) {
    for (let i = 0; i < count; i++) {
      const dur = (info.durations[group] && info.durations[group][i]) || 3;
      const dir = path.join(OUT, `_m-${group}-${i}`);
      fs.mkdirSync(dir, { recursive: true });
      await win.webContents.executeJavaScript(`window.__playMotion(${JSON.stringify(group)}, ${i})`);
      const step = (dur * 1000) / FRAMES;
      for (let k = 0; k < FRAMES; k++) {
        await sleep(k === 0 ? 120 : step);
        await shot(win, path.join(dir, `${k}.png`));
      }
      const outPng = path.join(OUT, `motion-${group}-${i}.png`);
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-start_number', '0', '-i', path.join(dir, '%d.png'),
        '-filter_complex', `tile=${FRAMES}x1:padding=4:color=white`, outPng]);
      fs.rmSync(dir, { recursive: true, force: true });
      console.log(`  motion ${group}[${i}]  ${dur.toFixed(1)}s`);
    }
  }
  console.log(`\n产物目录:${OUT}`);
  app.quit();
});
