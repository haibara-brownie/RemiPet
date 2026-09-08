'use strict';

// 把 Spine 图集按区域拆成一张张命名 PNG,按骨架的绘制顺序编号 —— 给 Cubism Editor
// 手工绑定当分层参考。Spine → Live2D 没有自动转换(.moc3 只有 Cubism Editor 能生成),
// 这个脚本只省掉「从图集里抠部件」这一步;摆位、网格、变形器仍是人工活。
// ⚠️ 从游戏客户端 / 官方资源提取的贴图仅限私用,不能分发。
//
// 用法: npx electron scripts/unpack-spine-atlas.js <xx.atlas> [<xx.json 骨架>] [输出目录]
// 产物: <输出目录>/NN_<slot>__<attachment>.png + layers.json(尺寸、offset、rotate、绘制顺序)

const { app, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function parseAtlas(text) {
  const lines = text.split(/\r?\n/);
  const pages = [];
  let page = null;
  let region = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { page = null; region = null; continue; }
    if (!page) { page = { file: line.trim(), regions: [] }; pages.push(page); continue; }
    const m = line.match(/^(\s*)([^:]+):\s*(.*)$/);
    if (!m) { region = { name: line.trim() }; page.regions.push(region); continue; }
    const key = m[2].trim();
    const vals = m[3].split(',').map((v) => v.trim());
    const target = region || page;
    if (key === 'bounds') { target.x = +vals[0]; target.y = +vals[1]; target.w = +vals[2]; target.h = +vals[3]; }
    else if (key === 'xy') { target.x = +vals[0]; target.y = +vals[1]; }
    else if (key === 'size') { target.w = +vals[0]; target.h = +vals[1]; }
    else if (key === 'orig') { target.ow = +vals[0]; target.oh = +vals[1]; }
    else if (key === 'offset') { target.ox = +vals[0]; target.oy = +vals[1]; }
    else if (key === 'offsets') { target.ox = +vals[0]; target.oy = +vals[1]; target.ow = +vals[2]; target.oh = +vals[3]; }
    else if (key === 'rotate') { target.rotate = vals[0] === 'true' ? 90 : (vals[0] === 'false' ? 0 : +vals[0]); }
    else if (key === 'index') { target.index = +vals[0]; }
  }
  return pages;
}

// 骨架 JSON:slots 顺序即绘制顺序;attachments 里 path 字段可能覆盖区域名
function drawOrder(skelPath) {
  const order = new Map(); // regionName → { i, slot, attachment }
  if (!skelPath) return order;
  const sk = JSON.parse(fs.readFileSync(skelPath, 'utf8'));
  const slots = (sk.slots || []).map((s) => s.name);
  const skins = Array.isArray(sk.skins) ? sk.skins : Object.entries(sk.skins || {}).map(([name, attachments]) => ({ name, attachments }));
  for (const skin of skins) {
    for (const [slot, atts] of Object.entries(skin.attachments || {})) {
      for (const [attName, att] of Object.entries(atts)) {
        const regionName = att.path || attName;
        if (!order.has(regionName)) order.set(regionName, { i: slots.indexOf(slot), slot, attachment: attName });
      }
    }
  }
  return order;
}

app.whenReady().then(() => {
  const [atlasPath, skelPath, outArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!atlasPath) { console.error('用法: npx electron scripts/unpack-spine-atlas.js <xx.atlas> [<xx.json>] [输出目录]'); app.exit(1); return; }
  const out = outArg || path.join(path.dirname(atlasPath), 'layers');
  fs.mkdirSync(out, { recursive: true });
  const pages = parseAtlas(fs.readFileSync(atlasPath, 'utf8'));
  const order = drawOrder(skelPath && skelPath.endsWith('.json') ? skelPath : null);
  const manifest = [];
  for (const page of pages) {
    const img = nativeImage.createFromPath(path.join(path.dirname(atlasPath), page.file));
    if (img.isEmpty()) { console.error('读不到贴图:', page.file); continue; }
    for (const r of page.regions) {
      // 旋转 90 度的区域在图集里是躺着存的:先按存储尺寸裁,再转回来
      const stored = r.rotate === 90 || r.rotate === 270 ? { w: r.h, h: r.w } : { w: r.w, h: r.h };
      const crop = img.crop({ x: r.x, y: r.y, width: stored.w, height: stored.h });
      const meta = order.get(r.name) || { i: 9999, slot: '?', attachment: r.name };
      const safe = (s) => String(s).replace(/[^\w一-龥-]+/g, '_');
      const file = path.join(out, `${String(meta.i).padStart(3, '0')}_${safe(meta.slot)}__${safe(meta.attachment)}.png`);
      fs.writeFileSync(file, crop.toPNG());
      if (r.rotate) execFileSync('sips', ['-r', String(360 - r.rotate), file, '--out', file], { stdio: 'ignore' });
      manifest.push({ file: path.basename(file), region: r.name, slot: meta.slot, drawIndex: meta.i,
        size: [r.w, r.h], orig: [r.ow ?? r.w, r.oh ?? r.h], offset: [r.ox ?? 0, r.oy ?? 0], rotate: r.rotate || 0 });
    }
  }
  manifest.sort((a, b) => a.drawIndex - b.drawIndex);
  fs.writeFileSync(path.join(out, 'layers.json'), JSON.stringify(manifest, null, 2));
  console.log(`✅ 拆出 ${manifest.length} 层 → ${out}(编号即绘制顺序,小在下大在上)`);
  app.quit();
});
