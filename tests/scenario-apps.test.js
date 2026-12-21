#!/usr/bin/env node
/* 场景 App 静态校验（零依赖，可直接 node 运行）
 * 扫描 apps/registry.js 中 type === 'scenario' 的 App：
 *   - 标准目录文件是否齐全
 *   - app.config.js 必填字段与目录名是否一致
 *   - app-kit 拷贝是否与 shared/app-kit 一致
 *   - 页面是否引用合规脚注、是否出现禁用词/外链
 * 用法：node tests/scenario-apps.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const registry = require(path.join(ROOT, 'apps/registry.js'));
const scenarioApps = registry.apps.filter((a) => a.type === 'scenario');

const REQUIRED_FILES = [
  'index.html', 'app.config.js', 'app.js', 'styles.css',
  'app-kit.css', 'app-kit.js', 'README.md'
];

const FORBIDDEN = [
  '分红', '股息', '原始股', '稳赚', '保本', '避税',
  '割韭菜', '颠覆', '打倒', '股份', '股东', '人人获利'
];

let failures = 0;
let checks = 0;

function check(cond, msg) {
  checks += 1;
  if (!cond) {
    failures += 1;
    console.error('  FAIL ' + msg);
  }
}

function readIf(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; }
}

function testApp(app) {
  const dir = path.dirname(path.join(ROOT, app.entry));
  const rel = path.relative(ROOT, dir);
  console.log('- ' + app.id + ' (' + rel + ')');

  for (const f of REQUIRED_FILES) {
    check(fs.existsSync(path.join(dir, f)), app.id + ': 缺少文件 ' + f);
  }

  let cfg = null;
  try {
    cfg = require(path.join(dir, 'app.config.js'));
  } catch (e) {
    check(false, app.id + ': app.config.js 无法加载: ' + e.message);
  }

  if (cfg) {
    check(cfg.id === app.id, app.id + ': config.id 应等于 ' + app.id + '，实际 ' + cfg.id);
    check(cfg.id === path.basename(dir), app.id + ': config.id 应与目录名一致');
    check(cfg.type === 'scenario', app.id + ': config.type 应为 scenario');
    check(!!cfg.name && !!cfg.tagline, app.id + ': 缺少 name/tagline');
    check(cfg.entry === app.entry, app.id + ': config.entry 与 registry 不一致');
    check(/^cg_[a-z0-9]+_$/.test(cfg.storagePrefix || ''), app.id + ': storagePrefix 应形如 cg_<短名>_');
    check(typeof cfg.compliance === 'string' && cfg.compliance.includes('预演') && cfg.compliance.includes('不承诺'),
      app.id + ': compliance 需包含「预演」与「不承诺」');
  }

  // app-kit 同步校验
  for (const f of ['app-kit.css', 'app-kit.js']) {
    const src = readIf(path.join(ROOT, 'shared/app-kit', f));
    const dst = readIf(path.join(dir, f));
    check(src != null && dst != null && src === dst, app.id + ': ' + f + ' 与 shared/app-kit 不一致，请执行同步命令');
  }

  // 可选的浏览器 SDK 拷贝（用到的场景 App 必须与 shared 一致）
  if (fs.existsSync(path.join(dir, 'common-gain.js'))) {
    const sdkSrc = readIf(path.join(ROOT, 'shared/sdk/browser/common-gain.js'));
    const sdkDst = readIf(path.join(dir, 'common-gain.js'));
    check(sdkSrc != null && sdkDst != null && sdkSrc === sdkDst,
      app.id + ': common-gain.js 与 shared/sdk/browser 不一致，请执行同步命令');
  }

  // 文本检查
  const textFiles = ['index.html', 'app.config.js', 'app.js', 'styles.css', 'seed.js', 'README.md'];
  const allText = textFiles.map((f) => readIf(path.join(dir, f)) || '').join('\n');

  for (const w of FORBIDDEN) {
    check(!allText.includes(w), app.id + ': 出现禁用词「' + w + '」');
  }
  check(!/https?:\/\//i.test(allText), app.id + ': 出现外部链接（原型阶段禁止外链/CDN）');
  check(/id="app"/.test(readIf(path.join(dir, 'index.html')) || ''), app.id + ': index.html 缺少 #app 挂载点');

  const html = readIf(path.join(dir, 'index.html')) || '';
  for (const asset of ['styles.css', 'app-kit.css', 'app.config.js', 'app-kit.js', 'app.js']) {
    check(html.includes(asset), app.id + ': index.html 未引用 ' + asset);
  }

  const js = readIf(path.join(dir, 'app.js')) || '';
  check(js.includes('complianceFooter') || js.includes('预演'), app.id + ': app.js 未输出合规声明');
}

console.log('场景 App 校验：共 ' + scenarioApps.length + ' 个');
for (const app of scenarioApps) testApp(app);

if (scenarioApps.length === 0) {
  console.log('未登记场景 App，跳过。');
}

console.log('\n' + (failures === 0 ? 'PASS' : 'FAIL') + ' — ' + (checks - failures) + '/' + checks + ' 项通过');
process.exit(failures === 0 ? 0 : 1);
