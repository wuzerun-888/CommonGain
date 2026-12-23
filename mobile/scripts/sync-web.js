#!/usr/bin/env node
/* 共盈移动端 · 把统一 APP 的网页资产同步进 Android/iOS 原生工程
 *
 * 网页源码唯一来源：apps/commongain/
 * 原生工程内 www/ 是拷贝（和仓库共享组件的同步纪律一致），只能由本脚本写入。
 *
 * 用法：
 *   node mobile/scripts/sync-web.js          # 同步
 *   node mobile/scripts/sync-web.js --check  # 只校验是否一致（CI/测试用）
 */
'use strict';

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var ROOT = path.resolve(__dirname, '..', '..');
var SRC = path.join(ROOT, 'apps', 'commongain');
var FILES = [
  'index.html', 'styles.css', 'app.config.js', 'app-kit.js', 'app-kit.css',
  'common-gain.js', 'seed.js', 'app.js', 'manifest.webmanifest', 'icon.svg',
  'media-store.js', 'cloud.js'
];
var TARGETS = [
  path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'assets', 'www'),
  path.join(ROOT, 'mobile', 'ios', 'CommonGain', 'www')
];

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function main() {
  var checkOnly = process.argv.indexOf('--check') >= 0;
  var drift = 0;
  FILES.forEach(function (name) {
    var src = path.join(SRC, name);
    if (!fs.existsSync(src)) {
      console.error('缺少网页源文件：' + src);
      process.exit(2);
    }
    TARGETS.forEach(function (dir) {
      var dest = path.join(dir, name);
      var same = fs.existsSync(dest) && sha(src) === sha(dest);
      if (same) return;
      if (checkOnly) {
        drift += 1;
        console.error('不同步：' + path.relative(ROOT, dest));
      } else {
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(src, dest);
        console.log('同步 → ' + path.relative(ROOT, dest));
      }
    });
  });
  if (checkOnly) {
    if (drift > 0) {
      console.error('\n发现 ' + drift + ' 个文件与 apps/commongain 不一致，请运行 node mobile/scripts/sync-web.js');
      process.exit(1);
    }
    console.log('PASS — 两端 www 与 apps/commongain 完全一致（' + FILES.length + ' 个文件 × ' + TARGETS.length + ' 端）');
  } else {
    console.log('完成：' + FILES.length + ' 个文件 × ' + TARGETS.length + ' 端');
  }
}

main();
