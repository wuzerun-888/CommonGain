# 共盈移动端（Android / iOS 原生外壳）

> 版本 v0.1.0 ｜ 状态：本地构建验证通过的原型外壳，未上架、未签名发布
> 目标：把 `apps/commongain` 的统一共盈 APP 装进 Android 与 iOS 原生应用，离线可用、零第三方运行时依赖。

**直接下载测试包**（全部版本见 [Releases](https://github.com/wuzerun-888/CommonGain/releases)）：

| 平台 | 文件 | 要求与说明 |
| --- | --- | --- |
| Android | [CommonGain-v0.1.0-debug.apk](https://github.com/wuzerun-888/CommonGain/releases/download/v0.1.0/CommonGain-v0.1.0-debug.apk) | Android 7.0+，debug 签名，允许未知来源后直接安装，仅限内部测试 |
| iOS | [CommonGain-iOS-v0.1.0-unsigned.ipa](https://github.com/wuzerun-888/CommonGain/releases/download/v0.1.0/CommonGain-iOS-v0.1.0-unsigned.ipa) | iOS 15.0+（arm64），**未签名**，不能直装：用 Sideloadly 以自己 Apple ID 重签（步骤见下文「路线二」），或用 Xcode 打开工程自签（「路线一」），免费账号约 7 天续签 |

---

## 1. 做了什么

两个平台都是**极薄的原生外壳**，不另写一套业务界面：

- 界面、状态、算法、种子数据全部来自 `apps/commongain/`（网页唯一来源）；
- `mobile/scripts/sync-web.js` 把 12 个网页文件（含 `media-store.js`、`cloud.js`）原样同步到两端 `www/`，测试强制校验逐字节一致；`sw.js` 不进入原生壳；
- 原生层只负责：打包本地网页资产、提供安全上下文（localStorage 持久化）、系统文件选择、原生弹窗（`prompt/confirm/alert`）、返回键与安全区适配。

```text
mobile/
├── scripts/
│   ├── sync-web.js          # apps/commongain → 两端 www 同步与 --check 校验
│   └── gen-icons.swift      # 图标生成脚本（macOS CoreGraphics/PingFang，图标已入库）
├── android/                 # Gradle 工程（AGP 8.7.3 / Gradle 8.9 / compileSdk 35 / minSdk 24）
│   └── app/src/main/
│       ├── AndroidManifest.xml
│       ├── java/org/commongain/app/MainActivity.java
│       ├── assets/www/      # 同步拷贝（不手改）
│       └── res/             # 主题、颜色、图标（普通 + 自适应图标）
├── ios/                     # Xcode 工程（XcodeGen project.yml + 已生成的 CommonGain.xcodeproj）
│   └── CommonGain/
│       ├── AppDelegate.swift
│       ├── WebViewController.swift
│       ├── Info.plist
│       ├── Assets.xcassets/AppIcon.appiconset/
│       └── www/             # 同步拷贝（不手改）
└── README.md
```

| 项 | 取值 |
| --- | --- |
| 应用名 | 共盈 |
| 包名 / Bundle ID | `org.commongain.app`（占位，可改） |
| 版本 | `0.1.0`（versionCode / build 1） |
| 方向 | 仅竖屏（iPhone / 手机） |
| 网络 | **完全离线**：Android 不申请任何权限（连 `INTERNET` 都没有）；iOS 仅允许加载 bundle 内本地文件 |
| 存储 | 沿用 `cg_app_` 前缀的 `localStorage`，与网页版数据键一致 |

---

## 2. 平台实现要点

### Android（`mobile/android`）

- 网页资产从 `assets/www/` 提供：所有 `https://app.commongain.local/...` 请求在 `shouldInterceptRequest` 中映射到本地资产；其他 Host 一律 404。用本地 HTTPS 域是为了获得安全上下文，保证 `localStorage` 与 `BroadcastChannel`（同机多身份实时对话）正常。
- 不申请任何权限：不联网、不读写外部存储；选图走系统 `ACTION_GET_CONTENT`（`onShowFileChooser` + `onActivityResult`）。
- JS 弹窗中文化：`onJsAlert / onJsConfirm / onJsPrompt` 使用原生 `AlertDialog`（「共盈」标题、取消/确定）。
- 返回键：`onBackPressed` → `evaluateJavascript(window.__cgBack())`，页面内逐级返回，到首页后退出（`apps/commongain/app.js` 暴露了 `window.__cgBack`，浏览器里无副作用）。
- Android 15（targetSdk 35）强制 edge-to-edge：API 30+ 用 `WindowInsets` 给状态栏、导航栏、刘海和输入法留出 padding；状态栏/导航栏浅色底 + 深色图标。
- 禁用文件访问、禁用混合内容、`allowBackup=false`（本地数据不参与云备份）。

### iOS（`mobile/ios`）

- `WKWebView` 加载 bundle 内 `www/index.html`（`loadFileURL`，只允许读取 `www/` 目录）；`localStorage` 走默认 `WKWebsiteDataStore` 持久化。
- `WKUIDelegate` 实现 alert / confirm / prompt 的原生 `UIAlertController`（确认与输入框为中文按钮）。
- 文件选择由 WKWebView 原生支持（`<input type="file">`，图片仅存本机）；`Info.plist` 已写相机/相册用途说明。
- 布局贴合安全区，页面底色 `#f4f5f1`；状态栏深色文字；仅竖屏、仅 iPhone（`TARGETED_DEVICE_FAMILY = 1`）。
- 工程由 XcodeGen `project.yml` 生成，`CommonGain.xcodeproj` 已入库，可直接用 Xcode 打开；改工程配置请改 `project.yml` 后重新生成。

---

## 3. 构建

### 前置

- Node ≥ 18（只用于同步脚本与测试）
- Android：JDK 17 或 21、Android SDK Platform 35 + Build-Tools 35（本机已装 Android Studio 时直接设置 `ANDROID_HOME` 或写 `mobile/android/local.properties` 的 `sdk.dir`，该文件不入库）
- iOS：Xcode 15+，并在 Xcode → Settings → Platforms 安装 iOS 模拟器运行时（或连接真机，用自有团队签名）
- 可选：`xcodegen`（仅当修改了 `project.yml` 需要重新生成工程时）

### 1）先同步网页资产

```bash
node mobile/scripts/sync-web.js          # 同步 apps/commongain → 两端 www/
node mobile/scripts/sync-web.js --check  # 只校验一致性（测试/CI 用）
```

> 改了 `apps/commongain/` 任何网页文件后，都必须重新执行同步并一起提交。

### 2）Android

```bash
cd mobile/android
./gradlew assembleDebug
# 产物：mobile/android/app/build/outputs/apk/debug/app-debug.apk（约 160 KB）
```

安装到模拟器/真机：

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n org.commongain.app/.MainActivity
```

如本机 `JAVA_HOME` 不是 17/21（例如 Android Studio 自带 JDK 25 会与 Gradle 8.9 不兼容），显式指定：

```bash
JAVA_HOME="$HOME/.jdks/jdk-21.0.13.1+2/Contents/Home" ANDROID_HOME="$HOME/Library/Android/sdk" ./gradlew assembleDebug
```

### 3）iOS

用 Xcode 打开 `mobile/ios/CommonGain.xcodeproj`，选择模拟器/真机运行；或命令行：

```bash
cd mobile/ios
xcodebuild -project CommonGain.xcodeproj -scheme CommonGain \
  -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
```

修改 `project.yml` 后重新生成工程：

```bash
cd mobile/ios && xcodegen generate --spec project.yml
```

打未签名 IPA（无需 iOS 模拟器运行时，`xcodebuild` 找不到 destination 时也能出包；用于 Release 附件或自签分发）：

```bash
bash mobile/scripts/build-ios-ipa.sh
# 产物：mobile/ios/build/CommonGain-iOS-v<版本>-unsigned.ipa（arm64 / iPhoneOS SDK，未签名）
```

脚本做的是：`swiftc -target arm64-apple-ios15.0` 编译两个 Swift 文件 → `actool` 编译图标 → 拷入 `www/` 与 `Info.plist`（替换 Xcode 变量、合入图标键、补 `CFBundleSupportedPlatforms`/`MinimumOSVersion`）→ 打包 `Payload/CommonGain.app` 为 `.ipa`。未签名 IPA 不能直接装到未越狱设备，需自签工具重签或改用 Xcode 选择 Team 运行。

> 本机校验说明：当前环境 Xcode 15.2 未安装 iOS 模拟器运行时 / iOS 平台组件，`xcodebuild` 无法找到 destination；已通过 `swiftc -typecheck`（iphoneos/iphonesimulator）与直接编译打包模拟器 `.app`（含 `actool` 编译图标、ad-hoc 签名、`codesign --verify` 通过）验证源码与资源可构建。安装 Xcode 的 iOS 平台组件后即可用上面命令直接产出 `.app`。

**真机安装路线一：Xcode（免费 Apple ID 自签，需 Mac + 数据线）**

免费 Apple ID 的签名只能由你本人在自己电脑上完成（签名证书与描述文件由 Apple 按你的账号 + 设备 UDID 现场签发，无法由别人代签或提前生成）。工程已设为自动签名（`CODE_SIGN_STYLE = Automatic`），按下面步骤走即可：

1. **准备 Xcode 账号**：Xcode → Settings… → Accounts → 「+」→ Apple ID，登录你的 Apple ID（免费个人团队，无需付费）。
2. **安装 iOS 平台组件**：Xcode → Settings… → Platforms → 下载 iOS 17.2（约 6–7 GB）。缺它时 `xcodebuild` 会报 `iOS 17.2 is not installed`、找不到 destination。本机当前磁盘仅剩约 17 GB，下载前先腾点空间。
3. **打开工程**：`open mobile/ios/CommonGain.xcodeproj`
4. **选 Team**：左侧选 `CommonGain` target → Signing & Capabilities → 勾选 Automatically manage signing → Team 选 `你的名字 (Personal Team)`。若 `org.commongain.app` 已被别人注册（报 `is not available`），把 Bundle Identifier 改成 `com.<你的拼音>.commongain` 之类的唯一值即可。
5. **接手机**：用数据线连 Mac 并「信任此电脑」；iPhone 上打开 设置 → 隐私与安全性 → **开发者模式**（iOS 16+，改完要重启手机）。
6. **运行**：Xcode 顶部设备选你的 iPhone → 点 Run（▶）。首次会在手机上提示「未受信任的开发者」，去 设置 → 通用 → VPN 与设备管理 → 信任你的开发者证书，再点一次打开。
7. **有效期**：免费账号签出的应用 **7 天过期**，到期后重新点一次 Run 即可续签；只能装在你自己的设备上，最多同时 3 个应用。

**真机安装路线二：Sideloadly（不用装 Xcode / 不用下平台组件，推荐 iOS 18 及以上新系统）**

Sideloadly 是一个桌面端自签工具：把已经打好的未签名 IPA 交给它，它用你的 Apple ID 向 Apple 申请签名并直接装到连着的 iPhone。适合本机 Xcode 15.2 认不了新系统手机的情况。

1. **准备**：一台 Mac 或 Windows 电脑、一根数据线、你的 Apple ID（免费即可）、Release 附件 [CommonGain-iOS-v0.1.0-unsigned.ipa](https://github.com/wuzerun-888/CommonGain/releases/download/v0.1.0/CommonGain-iOS-v0.1.0-unsigned.ipa)（下载到电脑上，不用解压）。
2. **下载 Sideloadly**：只从官网 https://sideloadly.io 下载对应系统版本（macOS 选 macOS 包），安装。若 macOS 提示「无法验证开发者」，到 系统设置 → 隐私与安全性 点「仍要打开」。第三方工具不在本仓库维护范围内，安装失败时先升级到官网最新版。
3. **接手机**：数据线连电脑，iPhone 解锁并点「信任此电脑」；iPhone 上打开 设置 → 隐私与安全性 → **开发者模式**（iOS 16+，打开后重启手机）。
4. **填写并安装**：打开 Sideloadly →
   - 顶部 **Device** 选你的 iPhone；
   - 把 `.ipa` 文件拖进窗口（或点 IPA 图标选择文件）；
   - **Apple ID** 填你的 Apple ID（仅用于向 Apple 申请个人签名；你的密码直接交给 Apple 登录，Sideloadly 不代存；开了双重认证时按弹窗输入验证码）；
   - 点 **Start**，等进度走完，应用会装到手机桌面。
5. **首次打开**：若提示「未受信任的开发者」，去 设置 → 通用 → VPN 与设备管理 → 点你的 Apple ID（或开发者证书）→ 信任，再点应用打开。
6. **续签**：免费 Apple ID 签出的应用 **7 天过期**，到期后连电脑，Sideloadly 里同一套设置再点一次 Start 即覆盖续签（应用内本地数据一般保留，仍建议重要内容自行备份）；最多同时 3 个自签应用，仅限本人设备。
7. **安全提醒**：只用你自己的 Apple ID，不要把密码或验证码发给任何人或陌生工具；Sideloadly 不会提供、也不应被用于任何绕过签名或破解；它只是把 IPA 用你自己的免费签名装到你自己手机上的工具，不是上架或公发渠道。

> ⚠️ 版本匹配是本机的主要限制：这台 Mac 是 macOS 13.7.8（Intel）+ Xcode 15.2，最高只支持 iOS 17.2 平台（Xcode 16 起要求 macOS 14.5+）。如果你的 iPhone 已经升到 iOS 18 及以上，Xcode 15.2 无法识别该设备，走上面**路线二（Sideloadly）**最省事；也可在更新的 Mac（macOS 14.5+ / Xcode 16+）上打开本工程自签；或者先用 PWA：iPhone Safari 打开 GitHub Pages 上的统一 APP → 分享 → 添加到主屏幕，零签名、即点即用，功能与外壳内一致（唯一差别是离线打开需要联网加载页面）。

### 4）图标（可选重新生成）

图标沿用统一 APP 的绿色渐变 + 白色「共」设计，已随仓库提交：

```bash
swift mobile/scripts/gen-icons.swift "$PWD/mobile/android/app/src/main/res"   # Android 各密度 + 自适应前景
swift mobile/scripts/gen-icons.swift --ios "$PWD/mobile/ios/CommonGain/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
```

---

## 4. 已完成的验证（v0.1.0）

- **Android 模拟器实测（Android 15 / x86_64 AVD，API 35）**：APK 安装启动成功；首页、四大模块卡跳转、模块页、返回键逐级返回、底部导航、我的页、身份切换、原生中文 prompt 均正常；`dumpsys package` 确认无任何 `requested permissions`。
- **iOS**：Swift 源码在 iPhoneOS / iPhone Simulator SDK 下类型检查通过；手工编译产物为 x86_64 iOS Simulator Mach-O，`Info.plist`、图标资产（`actool`）、`www/` 资源齐全，`codesign --verify --strict` 通过。
- **自动校验**：`node tests/mobile.test.js`（同步一致性 + 原生配置/桥接断言）；`node mobile/scripts/sync-web.js --check`。

---

## 5. 限制与后续

- 这是**离线原型外壳**，不是上架版本：不含账号登录、推送、消息联网同步、崩溃上报与热更新；消息、动态、体验、贡献记录仍只保存在本机。
- 原生壳内不启用在线模式（`app.js` 在 `app.commongain.local` 域名下跳过 Service Worker 与在线探测），需要在线聊天请用手机浏览器 / PWA 打开部署好的在线服务（见 `docs/architecture/在线服务部署指南.md`）。
- 真机安装需要自备签名（Android release keystore / Apple Development 证书）；仓库不保存任何密钥。
- 上架前需按项目合规顺序完成：隐私政策、权限与数据清单、APP 备案、内容治理与算法备案评估等；当前包名 `org.commongain.app` 为占位。
- 后续接入 `services/im-gateway` 时，再加网络权限与 HTTPS 配置即可，外壳结构与同步纪律不变。
