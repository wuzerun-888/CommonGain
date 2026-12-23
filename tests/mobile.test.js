#!/usr/bin/env node
/* 共盈移动端 · 原生外壳静态校验（零依赖）
 *
 * 覆盖：
 * 1. apps/commongain → mobile/android/assets/www 与 mobile/ios/CommonGain/www 同步一致；
 * 2. Android 工程配置（包名、SDK、无第三方依赖、无权限声明、本地资产拦截、桥接与弹窗）；
 * 3. iOS 工程配置（XcodeGen 规格、Info.plist、Swift 桥接与离线边界、图标）；
 * 4. 网页侧为原生返回键提供的 __cgBack 钩子与首页模块卡 data-page。
 *
 * 用法：node tests/mobile.test.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var cp = require('child_process');

var ROOT = path.resolve(__dirname, '..');
var passed = 0;
var failed = 0;

function check(name, cond) {
  if (cond) { passed += 1; console.log('  PASS  ' + name); }
  else { failed += 1; console.log('  FAIL  ' + name); }
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/* ---------------- 1. 同步一致性 ---------------- */
console.log('\n移动端 · 网页资产同步');
var sync = cp.spawnSync(process.execPath, [path.join(ROOT, 'mobile', 'scripts', 'sync-web.js'), '--check'], { encoding: 'utf8' });
check('两端 www 与 apps/commongain 逐字节一致', sync.status === 0 && /PASS/.test(sync.stdout || ''));
check('同步脚本覆盖 10 个网页文件 × 2 端', (sync.stdout || '').indexOf('10 个文件 × 2 端') >= 0);
check('两端 index.html 与统一 APP 一致', read('mobile/android/app/src/main/assets/www/index.html') === read('apps/commongain/index.html') && read('mobile/ios/CommonGain/www/index.html') === read('apps/commongain/index.html'));

/* ---------------- 2. Android ---------------- */
console.log('\nAndroid 原生外壳');
var appGradle = read('mobile/android/app/build.gradle');
check('applicationId 为 org.commongain.app', appGradle.indexOf("applicationId 'org.commongain.app'") >= 0);
check('namespace 为 org.commongain.app', appGradle.indexOf("namespace 'org.commongain.app'") >= 0);
check('compileSdk 35 / targetSdk 35 / minSdk 24', /compileSdk 35/.test(appGradle) && /targetSdk 35/.test(appGradle) && /minSdk 24/.test(appGradle));
check('版本 0.1.0 / versionCode 1', /versionName '0\.1\.0'/.test(appGradle) && /versionCode 1/.test(appGradle));
check('无第三方依赖（无 dependencies 块 / implementation）', !/^\s*dependencies\s*\{/m.test(appGradle) && !/implementation\s+['"]/.test(appGradle));
check('Gradle Wrapper 使用 8.9', read('mobile/android/gradle/wrapper/gradle-wrapper.properties').indexOf('gradle-8.9-bin.zip') >= 0 && fs.existsSync(path.join(ROOT, 'mobile/android/gradlew')) && fs.existsSync(path.join(ROOT, 'mobile/android/gradle/wrapper/gradle-wrapper.jar')));
check('AGP 版本 8.7.3', read('mobile/android/build.gradle').indexOf("version '8.7.3'") >= 0);

var manifest = read('mobile/android/app/src/main/AndroidManifest.xml');
check('Android 不申请任何权限（离线边界）', manifest.indexOf('uses-permission') < 0);
check('Manifest 声明 MainActivity 为竖屏 + adjustResize', manifest.indexOf('android:name=".MainActivity"') >= 0 && manifest.indexOf('android:screenOrientation="portrait"') >= 0 && manifest.indexOf('android:windowSoftInputMode="adjustResize"') >= 0);
check('Manifest 禁用明文流量与云备份', manifest.indexOf('android:usesCleartextTraffic="false"') >= 0 && manifest.indexOf('android:allowBackup="false"') >= 0);
check('Manifest 主题与图标指向资源', manifest.indexOf('@style/AppTheme') >= 0 && manifest.indexOf('@mipmap/ic_launcher') >= 0);

var activity = read('mobile/android/app/src/main/java/org/commongain/app/MainActivity.java');
check('本地安全域拦截资产请求', activity.indexOf('https://" + APP_HOST + "/index.html"') >= 0 && activity.indexOf('shouldInterceptRequest') >= 0 && activity.indexOf('getAssets().open(ASSET_ROOT + p)') >= 0);
check('非本地请求一律 404（不联网）', activity.indexOf('return notFound();') >= 0 && /notFound\(\)/.test(activity));
check('DOM Storage 开启且禁用文件访问 / 混合内容', activity.indexOf('setDomStorageEnabled(true)') >= 0 && activity.indexOf('setAllowFileAccess(false)') >= 0 && activity.indexOf('MIXED_CONTENT_NEVER_ALLOW') >= 0);
check('系统文件选择器接入（onShowFileChooser / onActivityResult）', activity.indexOf('onShowFileChooser') >= 0 && activity.indexOf('onActivityResult') >= 0 && activity.indexOf('CATEGORY_OPENABLE') >= 0);
check('中文原生弹窗承接 JS alert/confirm/prompt', activity.indexOf('onJsAlert') >= 0 && activity.indexOf('onJsConfirm') >= 0 && activity.indexOf('onJsPrompt') >= 0 && activity.indexOf('setTitle("共盈")') >= 0);
check('返回键调用 window.__cgBack 桥接', activity.indexOf('__cgBack') >= 0 && activity.indexOf('onBackPressed') >= 0);
check('edge-to-edge 安全区处理（API 30+ Insets）', activity.indexOf('setDecorFitsSystemWindows(false)') >= 0 && activity.indexOf('WindowInsets.Type.systemBars()') >= 0 && activity.indexOf('WindowInsets.Type.ime()') >= 0);
check('debug 构建开启 WebView 调试、release 不开启', activity.indexOf('FLAG_DEBUGGABLE') >= 0 && activity.indexOf('setWebContentsDebuggingEnabled(true)') >= 0);
check('Android 图标资源齐全（普通 + 自适应）', fs.existsSync(path.join(ROOT, 'mobile/android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml')) && ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].every(function (d) {
  return fs.existsSync(path.join(ROOT, 'mobile/android/app/src/main/res/mipmap-' + d + '/ic_launcher.png')) && fs.existsSync(path.join(ROOT, 'mobile/android/app/src/main/res/mipmap-' + d + '/ic_launcher_foreground.png'));
}));

/* ---------------- 3. iOS ---------------- */
console.log('\niOS 原生外壳');
var appSwift = read('mobile/ios/CommonGain/AppDelegate.swift');
var webSwift = read('mobile/ios/CommonGain/WebViewController.swift');
check('Swift 入口挂载 WebViewController', appSwift.indexOf('window.rootViewController = WebViewController()') >= 0);
check('WKWebView 加载 bundle 内 www/index.html', webSwift.indexOf('loadFileURL(index, allowingReadAccessTo: dir)') >= 0 && webSwift.indexOf('forResource: "www/index"') >= 0);
check('JS alert/confirm/prompt 原生弹窗代理', webSwift.indexOf('runJavaScriptAlertPanelWithMessage') >= 0 && webSwift.indexOf('runJavaScriptConfirmPanelWithMessage') >= 0 && webSwift.indexOf('runJavaScriptTextInputPanelWithPrompt') >= 0 && webSwift.indexOf('UIAlertController') >= 0);
check('离线边界：仅允许本地文件导航', webSwift.indexOf('url.isFileURL ? .allow : .cancel') >= 0);
check('安全区适配 + 竖屏 + 深色状态栏', webSwift.indexOf('safeAreaLayoutGuide.topAnchor') >= 0 && webSwift.indexOf('preferredStatusBarStyle') >= 0);
check('Swift 无网络请求 API（URLSession / dataTask）', webSwift.indexOf('URLSession') < 0 && appSwift.indexOf('URLSession') < 0);

var plist = read('mobile/ios/CommonGain/Info.plist');
check('Info.plist 显示名为共盈', plist.indexOf('<string>共盈</string>') >= 0);
check('Info.plist 仅竖屏', plist.indexOf('UIInterfaceOrientationPortrait') >= 0 && plist.indexOf('UIInterfaceOrientationLandscape') < 0);
check('Info.plist 无出口合规加密声明', plist.indexOf('ITSAppUsesNonExemptEncryption') >= 0 && plist.indexOf('<false/>') >= 0);
check('Info.plist 写有相机与相册用途说明', plist.indexOf('NSCameraUsageDescription') >= 0 && plist.indexOf('NSPhotoLibraryUsageDescription') >= 0);

var yml = read('mobile/ios/project.yml');
check('XcodeGen 规格：iPhone-only / iOS 15 / org.commongain.app', yml.indexOf('PRODUCT_BUNDLE_IDENTIFIER: org.commongain.app') >= 0 && yml.indexOf('TARGETED_DEVICE_FAMILY: "1"') >= 0 && yml.indexOf('iOS: "15.0"') >= 0);
check('XcodeGen 以文件夹资源打包 www', yml.indexOf('path: CommonGain/www') >= 0 && yml.indexOf('type: folder') >= 0);
check('Xcode 工程与共享 scheme 已入库', fs.existsSync(path.join(ROOT, 'mobile/ios/CommonGain.xcodeproj/project.pbxproj')) && fs.existsSync(path.join(ROOT, 'mobile/ios/CommonGain.xcodeproj/xcshareddata/xcschemes/CommonGain.xcscheme')));
var pbx = read('mobile/ios/CommonGain.xcodeproj/project.pbxproj');
check('pbxproj 含 www 文件夹引用与 App 目标', pbx.indexOf('www') >= 0 && pbx.indexOf('CommonGain') >= 0);
check('iOS AppIcon 1024 PNG 为 RGB 无透明通道', (function () {
  var p = path.join(ROOT, 'mobile/ios/CommonGain/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png');
  if (!fs.existsSync(p)) return false;
  var buf = fs.readFileSync(p);
  return buf.readUInt32BE(16) === 1024 && buf.readUInt32BE(20) === 1024 && buf[25] === 2;
})());
check('图标 Contents.json 为单尺寸 1024', read('mobile/ios/CommonGain/Assets.xcassets/AppIcon.appiconset/Contents.json').indexOf('"size" : "1024x1024"') >= 0);

/* ---------------- 4. 网页侧桥接 ---------------- */
console.log('\n网页侧原生桥接');
var appJs = read('apps/commongain/app.js');
check('暴露 window.__cgBack 且浏览器无副作用', appJs.indexOf("if (typeof window !== 'undefined') window.__cgBack = nativeBack;") >= 0);
check('__cgBack 覆盖规则页与聊天室返回', /rules: 'me'/.test(appJs) && /chatroom: 'chat'/.test(appJs));
check('首页模块卡携带 data-page 供 nav 动作使用', /data-page="' \+ key \+ '"/.test(appJs));

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ' — ' + passed + '/' + (passed + failed) + ' 项通过');
process.exit(failed === 0 ? 0 : 1);
