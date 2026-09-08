#!/usr/bin/env node
'use strict';

// 取 Live2D 运行所需但不入库的两样东西(都从官方来源下载,幂等):
//   1. Cubism Core(Live2D 专有软件,个人可随 app 分发,不该在源码仓库里再分发)
//      → vendor/live2dcubismcore.min.js
//   2. 示例模型 Mao(Free Material License,个人可嵌入作品分发)
//      → assets/live2d/mao/(我们自己写的 pet.json 映射在仓库里)
// 用法: node scripts/setup-live2d.js        (npm install 后自动执行 postinstall)
// 离线时只提示不报错,不打断 npm install。

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const CORE_URL = 'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js';
const CORE_DEST = path.join(ROOT, 'vendor', 'live2dcubismcore.min.js');

// 钉死到 Live2D 官方示例仓库的固定 ref,避免上游改动让哈希对不上
const SAMPLES_REF = process.env.REMI_L2D_REF || 'b1de66b0b1f1cb881d95fb6158622aeb6a2827bd';
const MAO_BASE = `https://raw.githubusercontent.com/Live2D/CubismWebSamples/${SAMPLES_REF}/Samples/Resources/Mao/`;
const MAO_DEST = path.join(ROOT, 'assets', 'live2d', 'mao');
const MAO_FILES = [
  'Mao.model3.json', 'Mao.moc3', 'Mao.2048/texture_00.png',
  'Mao.physics3.json', 'Mao.pose3.json', 'Mao.cdi3.json',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `expressions/exp_0${i}.exp3.json`),
  'motions/mtn_01.motion3.json', 'motions/sample_01.motion3.json',
  'motions/mtn_02.motion3.json', 'motions/mtn_03.motion3.json', 'motions/mtn_04.motion3.json',
  'motions/special_01.motion3.json', 'motions/special_02.motion3.json', 'motions/special_03.motion3.json',
];

// 首次成功下载后钉上的 sha256;为空表示只打印不校验
const SHA256 = {
  'core': '25ae938cb4fe282ce189b357bcc97e603d1e1f7ec78bf04150d401c23cdc792f',
  'mao/Mao.model3.json': 'd5fb29f93ef3cf3eba96b5aa9538eca063abbebee81a8d2dbeecea0cef4fecba',
  'mao/Mao.moc3': 'ad5195b39e35e0da8ba0c825ad9cc2d60571502007f6f7d4f00963b768bb90d8',
  'mao/Mao.2048/texture_00.png': '0b97283d69e62d346bcca25f8a91a5dd477f2e668ad9801b15fa7f108631c624',
  'mao/Mao.physics3.json': '27de73695ca6418a84953a0b2776e78160f9d0b988521e9bbfa02ff913f20a6d',
  'mao/Mao.pose3.json': 'efac160eccb7183ee6555d4e53a739042e1c55b92f59a99c2e4bed8e73a5ab91',
  'mao/Mao.cdi3.json': 'f261069f302c013f1c60b48045aa4bf5ac2cb086ebb54917f7e5c3f47e5c8f81',
  'mao/expressions/exp_01.exp3.json': 'afbe54559e428acdaf43190d1c497792048c35ed37979f33d9a37c70181ddf5b',
  'mao/expressions/exp_02.exp3.json': '6d35132627f9e362e526c0ce8c2152ece2b305c9abd3368da43460c2af8538f6',
  'mao/expressions/exp_03.exp3.json': '460a3077d61adfdd1e6b9a062d0d7c3fcc2fb74c80f67ec3649982a9fab49bee',
  'mao/expressions/exp_04.exp3.json': 'abad61f4ec7f1a157d6b914643e5bd4ffb29964e67f538cace420ebc9f69a716',
  'mao/expressions/exp_05.exp3.json': '331fe0d9c78861496a9cc9acba9650f295a72af8c36df7036ab8a372840d2cc1',
  'mao/expressions/exp_06.exp3.json': '52f1e391008d61efb17a33602c004a637a42bdb8af8aca3d2319ac5dac215ed1',
  'mao/expressions/exp_07.exp3.json': '8bf587d3d7bef509166c8ff95cc9f47c23c895eaf55f9d95110263e44452a53a',
  'mao/expressions/exp_08.exp3.json': '761190452e48d22727fce91e76270af2c27b0bb0ee3d04b2c6b0dc6cec49f88d',
  'mao/motions/mtn_01.motion3.json': '4a17c9b0b4ffd42ee5b8386cba0ae18916953ac693d79f44cd831bf5d59877f6',
  'mao/motions/sample_01.motion3.json': '21293d1d7c91f8d8b055f5215274df663e345a198517ebf8e3d26613ba37324a',
  'mao/motions/mtn_02.motion3.json': 'aa8c78c03f1d5fe143eedecfb7d077e7e4a7804c93723ba661eef2dd6a5d5ae0',
  'mao/motions/mtn_03.motion3.json': 'e31eab8c371a253322c68968dbe5895e3029562f31a5b8d277012e94b0a6badd',
  'mao/motions/mtn_04.motion3.json': 'a95f67d35c81755dee7f3be1e5e60171f090026725f628c99a1e3585985a1ac1',
  'mao/motions/special_01.motion3.json': '141320d2e8913097156bf61aa2c27cd51ffcf8ba5d288172da288d2afcc164db',
  'mao/motions/special_02.motion3.json': '68e6e12c14d2c06504891971dcdce7771637aedbda9ef5edc616fd4f6972d20c',
  'mao/motions/special_03.motion3.json': 'fe6b990b6d26a48955c0b33e27c3de8e020c98d2d06be41dcdfecdd053e6dd0f',
};

function fetch(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'user-agent': 'remi-pet-setup' } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume();
        return resolve(fetch(new URL(res.headers.location, url).href, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode} ${url}`)); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    }).on('error', reject);
  });
}

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

async function ensure(url, dest, key) {
  const want = SHA256[key];
  if (fs.existsSync(dest)) {
    if (!want || sha256(fs.readFileSync(dest)) === want) return { key, status: 'ok', hash: want || sha256(fs.readFileSync(dest)) };
    console.log(`  ↻ ${key} 哈希不符,重新下载`);
  }
  const buf = await fetch(url);
  const got = sha256(buf);
  if (want && got !== want) throw new Error(`${key} 校验失败:期望 ${want.slice(0, 12)}… 实得 ${got.slice(0, 12)}…`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dest);
  return { key, status: 'downloaded', hash: got };
}

async function main() {
  const jobs = [['core', CORE_URL, CORE_DEST]];
  for (const f of MAO_FILES) jobs.push([`mao/${f}`, MAO_BASE + f, path.join(MAO_DEST, f)]);
  let downloaded = 0;
  const hashes = {};
  for (const [key, url, dest] of jobs) {
    const r = await ensure(url, dest, key);
    hashes[key] = r.hash;
    if (r.status === 'downloaded') downloaded++;
  }
  console.log(`✅ Live2D 素材就绪:${jobs.length} 个文件(本次下载 ${downloaded} 个)`);
  console.log('   Core  →', path.relative(ROOT, CORE_DEST));
  console.log('   Mao   →', path.relative(ROOT, MAO_DEST) + '/');
  if (process.argv.includes('--print-hashes')) console.log(JSON.stringify(hashes, null, 2));
}

main().catch((err) => {
  console.error('⚠️  Live2D 素材未能全部下载:', err.message);
  console.error('   稍后有网络时再跑一次: npm run setup');
  // postinstall 里不要让 npm install 失败
  process.exit(process.argv.includes('--strict') ? 1 : 0);
});
