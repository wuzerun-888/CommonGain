/*
 * 共盈移动端 · 图标生成脚本（macOS 系统自带 CoreGraphics / CoreText / PingFang SC）
 *
 * 设计沿用 apps/commongain/icon.svg：绿色渐变底 + 白色「共」。
 * 用法（在仓库根目录执行）：
 *   swift mobile/scripts/gen-icons.swift "$PWD/mobile/android/app/src/main/res"
 *   swift mobile/scripts/gen-icons.swift --ios "$PWD/mobile/ios/CommonGain/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
 *
 * Android 输出：mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png 与 ic_launcher_foreground.png
 * iOS 输出：1024x1024 RGB（无透明通道）AppIcon-1024.png
 */
import AppKit
import CoreGraphics
import CoreText

func render(size: Int, out: String, glyphScale: CGFloat, rounded: Bool, opaque: Bool, foregroundOnly: Bool) {
    let s = CGFloat(size)
    let cs = CGColorSpaceCreateDeviceRGB()
    let info = opaque ? CGImageAlphaInfo.noneSkipLast.rawValue : CGImageAlphaInfo.premultipliedLast.rawValue
    guard let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: info) else { exit(1) }
    ctx.setAllowsAntialiasing(true)
    ctx.interpolationQuality = .high
    if !foregroundOnly {
        let c1 = CGColor(red: 31.0/255, green: 122.0/255, blue: 92.0/255, alpha: 1)
        let c2 = CGColor(red: 58.0/255, green: 165.0/255, blue: 126.0/255, alpha: 1)
        let grad = CGGradient(colorsSpace: cs, colors: [c1, c2] as CFArray, locations: [0, 1])!
        let rect = CGRect(x: 0, y: 0, width: s, height: s)
        ctx.saveGState()
        if rounded {
            ctx.addPath(CGPath(roundedRect: rect, cornerWidth: s * 0.22, cornerHeight: s * 0.22, transform: nil))
            ctx.clip()
        }
        ctx.drawLinearGradient(grad, start: CGPoint(x: 0, y: s), end: CGPoint(x: s, y: 0), options: [])
        ctx.restoreGState()
    }
    let font = CTFontCreateWithName("PingFangSC-Semibold" as CFString, s * glyphScale, nil)
    let attr: [NSAttributedString.Key: Any] = [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(red: 1, green: 1, blue: 1, alpha: 1)
    ]
    let astr = NSAttributedString(string: "共", attributes: attr)
    let line = CTLineCreateWithAttributedString(astr)
    let b = CTLineGetBoundsWithOptions(line, .useOpticalBounds)
    ctx.textPosition = CGPoint(x: (s - b.width) / 2 - b.origin.x, y: (s - b.height) / 2 - b.origin.y)
    CTLineDraw(line, ctx)
    let img = ctx.makeImage()!
    let rep = NSBitmapImageRep(cgImage: img)
    let data = rep.representation(using: .png, properties: [:])!
    try! data.write(to: URL(fileURLWithPath: out))
}

let args = CommandLine.arguments
if args.count > 1 && args[1] == "--ios" {
    render(size: 1024, out: args[2], glyphScale: 0.56, rounded: false, opaque: true, foregroundOnly: false)
} else {
    let res = args[1]
    let legacy: [(String, Int)] = [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]
    for (d, px) in legacy {
        let dir = "\(res)/mipmap-\(d)"
        try! FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
        render(size: px, out: "\(dir)/ic_launcher.png", glyphScale: 0.62, rounded: true, opaque: false, foregroundOnly: false)
    }
    let fg: [(String, Int)] = [("mdpi", 108), ("hdpi", 162), ("xhdpi", 216), ("xxhdpi", 324), ("xxxhdpi", 432)]
    for (d, px) in fg {
        let dir = "\(res)/mipmap-\(d)"
        render(size: px, out: "\(dir)/ic_launcher_foreground.png", glyphScale: 0.42, rounded: false, opaque: false, foregroundOnly: true)
    }
}
