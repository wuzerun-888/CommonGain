#!/bin/bash
# 构建未签名 iOS IPA（arm64 / iPhoneOS SDK），用于内部分发或自签工具重签。
# 用法：bash mobile/scripts/build-ios-ipa.sh [输出路径，默认 mobile/ios/build/CommonGain-iOS-v0.1.0-unsigned.ipa]
# 说明：不需要 iOS 平台运行时（xcodebuild 找不到 destination 时也能出包）；
#      未签名 IPA 不能直接装到未越狱设备，需用 Sideloadly / 爱思助手 / AltStore 以自己 Apple ID 重签，
#      或改用 Xcode 打开 mobile/ios/CommonGain.xcodeproj 选择 Team 运行。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IOSS="$ROOT/mobile/ios"
VER="$(grep -m1 'MARKETING_VERSION' "$IOSS/project.yml" | sed -E 's/.*"([0-9.]+)".*/\1/')"
APP_ID="org.commongain.app"
EXE="CommonGain"
OUT="${1:-$IOSS/build/CommonGain-iOS-v${VER}-unsigned.ipa}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

APP="$WORK/Payload/$EXE.app"
mkdir -p "$APP"

# 1. 编译 Swift 源码（arm64 设备）
SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
xcrun --sdk iphoneos swiftc -target "arm64-apple-ios15.0" -sdk "$SDK" -O -parse-as-library \
  -o "$APP/$EXE" "$IOSS/CommonGain/AppDelegate.swift" "$IOSS/CommonGain/WebViewController.swift"

# 2. 编译图标资产
# 注意：本机缺 iOS 模拟器运行时时 actool 会打印该警告并以 1 退出，但 PNG 与 partial plist 已正常产出；
#       因此这里不把退出码当失败，改为检查产物是否齐全。
xcrun actool "$IOSS/CommonGain/Assets.xcassets" --compile "$APP" --platform iphoneos \
  --minimum-deployment-target 15.0 --app-icon AppIcon --target-device iphone \
  --output-partial-info-plist "$WORK/partial.plist" --output-format human-readable-text >/dev/null 2>&1 || true
[ -f "$WORK/partial.plist" ] && [ -f "$APP/AppIcon60x60@2x.png" ] || { echo "actool 未产出图标或 partial plist" >&2; exit 1; }

# 3. 网页资产（与 apps/commongain 保持同步，先跑 sync-web.js 校验/同步）
cp -R "$IOSS/CommonGain/www" "$APP/www"
printf 'APPL????' > "$APP/PkgInfo"

# 4. 生成 Info.plist（替换 Xcode 构建变量并合入图标键）
python3 - "$IOSS/CommonGain/Info.plist" "$WORK/partial.plist" "$APP/Info.plist" "$EXE" "$APP_ID" "$VER" <<'PY'
import plistlib, sys
src, partial, dst, exe, app_id, ver = sys.argv[1:7]
raw = open(src, 'rb').read()
for k, v in {
    b'$(EXECUTABLE_NAME)': exe.encode(),
    b'$(PRODUCT_BUNDLE_IDENTIFIER)': app_id.encode(),
    b'$(PRODUCT_NAME)': exe.encode(),
    b'$(MARKETING_VERSION)': ver.encode(),
    b'$(CURRENT_PROJECT_VERSION)': b'1',
}.items():
    raw = raw.replace(k, v)
info = plistlib.loads(raw)
part = plistlib.load(open(partial, 'rb'))
for k in ('CFBundleIcons', 'CFBundleIcons~ipad', 'CFBundleIconName', 'CFBundlePrimaryIcon'):
    if k in part:
        info[k] = part[k]
info['CFBundleSupportedPlatforms'] = ['iPhoneOS']
info['MinimumOSVersion'] = '15.0'
info['DTPlatformName'] = 'iphoneos'
info['UIDeviceFamily'] = [1]
plistlib.dump(info, open(dst, 'wb'))
PY

# 5. 打包为 IPA（未签名）
mkdir -p "$(dirname "$OUT")"
( cd "$WORK" && rm -f "$OUT" && zip -qry "$OUT" Payload )

echo "IPA: $OUT"
ls -lh "$OUT"
shasum -a 256 "$OUT"
